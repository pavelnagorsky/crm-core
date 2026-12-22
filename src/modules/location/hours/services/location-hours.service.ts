import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppCacheService } from '../../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../../shared/cache/cache-dependency.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationHoursUpdated } from '../../events/location.events.js';
import { LOCATION_HOURS_CACHE } from '../cache/location-hours.cache.js';
import { HoursChangeInput } from '../interfaces/hours-change-input.interface.js';
import { HoursChange } from '../interfaces/hours-change.interface.js';
import { HoursDayText } from '../interfaces/hours-day-text.interface.js';
import { HoursDay } from '../interfaces/hours-day.interface.js';
import { HoursOverrideInput } from '../interfaces/hours-override-input.interface.js';
import { HoursOverrideText } from '../interfaces/hours-override-text.interface.js';
import { HoursOverride } from '../interfaces/hours-override.interface.js';
import { LocationHoursDate } from '../interfaces/location-hours-date.interface.js';
import { LocationHoursUpdatedPayload } from '../interfaces/location-hours-updated-payload.interface.js';
import { LocationHours } from '../interfaces/location-hours.interface.js';
import { LocationPublicHours } from '../interfaces/location-public-hours.interface.js';
import {
  applyHoursChange,
  assertOverrideRoom,
  auditHoursDays,
  auditHoursOverride,
  hoursDaysFromInput,
  hoursOverrideFromInput,
} from '../rules/location-hours.rules.js';
import { hasHoursFrom, hoursByDate } from '../rules/hours-on-date.rules.js';

const DAY_SELECT = {
  weekday: true,
  openMinute: true,
  closeMinute: true,
} satisfies Prisma.LocationHoursDaySelect;

const OVERRIDE_INCLUDE = {
  days: { select: DAY_SELECT, orderBy: { weekday: 'asc' } },
} satisfies Prisma.LocationHoursOverrideInclude;

type OverrideRow = Prisma.LocationHoursOverrideGetPayload<{
  include: typeof OVERRIDE_INCLUDE;
}>;

type LockedLocation = { brandId: string; timezone: string };

/**
 * The week and the special hours of a location (docs/resources-rental-tech.md, 4 and 8.2). Owns
 * `LocationHoursDay`, `LocationHoursOverride` and its days. Every write takes the location row FOR UPDATE, so two
 * edits go one after another; the new hours never touch existing bookings.
 */
@Injectable()
export class LocationHoursService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cache: AppCacheService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** From the cache; with `tx` straight from the database, for a check under locks. */
  read(locationId: string, tx?: Prisma.TransactionClient): Promise<LocationHours> {
    if (tx) return this.load(locationId, tx);
    return this.cache.getOrLoad(LOCATION_HOURS_CACHE, { locationId }, () =>
      this.load(locationId, this.db),
    );
  }

  /** The week and the special hours that touch the days `from`-`to` (the booking window). */
  async publicHours(
    locationId: string,
    from: string,
    to: string,
  ): Promise<LocationPublicHours> {
    const hours = await this.read(locationId);
    return {
      week: hours.week,
      overrides: hours.overrides
        .filter(
          (override) =>
            override.dateFrom <= to &&
            (override.dateTo === null || override.dateTo >= from),
        )
        .map(({ dateFrom, dateTo, days }) => ({ dateFrom, dateTo, days })),
    };
  }

  /** The hours on each date from `from` to `to`, YYYY-MM-DD inclusive, of hours read or drafted before. */
  byDate(hours: LocationHours, from: string, to: string): LocationHoursDate[] {
    return hoursByDate(hours, from, to);
  }

  /** Dates from `from` to `to` that special hours close for everyone (no working day in them). */
  async closedDates(
    locationId: string,
    from: string,
    to: string,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    const hours = await this.read(locationId, tx);
    return hoursByDate(hours, from, to)
      .filter((item) => item.closed)
      .map((item) => item.date);
  }

  /** Whether the location has hours on some day from its `today` on. */
  async hasHoursFrom(locationId: string, today: string): Promise<boolean> {
    return hasHoursFrom(await this.read(locationId), today);
  }

  /** The same rule for many locations at once: those with hours on some day from their today on. */
  async locationIdsWithHoursFrom(
    todayByLocation: ReadonlyMap<string, string>,
  ): Promise<Set<string>> {
    if (todayByLocation.size === 0) return new Set();
    const ids = [...todayByLocation.keys()];
    const [week, overrides] = await Promise.all([
      this.db.locationHoursDay.findMany({
        where: { locationId: { in: ids } },
        select: { locationId: true, ...DAY_SELECT },
      }),
      this.db.locationHoursOverride.findMany({
        where: {
          locationId: { in: ids },
          OR: [{ dateTo: null }, { dateTo: { gte: TimeUtils.dateOnly(minDate(todayByLocation)) } }],
        },
        include: OVERRIDE_INCLUDE,
      }),
    ]);
    return new Set(
      ids.filter((locationId) =>
        hasHoursFrom(
          {
            week: week.filter((day) => day.locationId === locationId),
            overrides: overrides
              .filter((override) => override.locationId === locationId)
              .map(toOverride),
          },
          todayByLocation.get(locationId)!,
        ),
      ),
    );
  }

  /** The hours after one edit, checked as the save would check it; nothing is written. */
  async draft(locationId: string, change: HoursChangeInput): Promise<LocationHours> {
    const location = await this.db.location.findUnique({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: { timezone: true },
    });
    if (!location) throw new NotFoundException('Location not found');
    const hours = await this.load(locationId, this.db);
    return applyHoursChange(hours, this.checkChange(hours, change, location.timezone));
  }

  async replaceWeek(
    locationId: string,
    input: readonly HoursDayText[],
    actor: AuditActor,
  ): Promise<LocationHours> {
    const week = hoursDaysFromInput(input);
    await this.write('location-hours.week', locationId, async (tx, location) => {
      const before = await tx.locationHoursDay.findMany({
        where: { locationId },
        select: DAY_SELECT,
        orderBy: { weekday: 'asc' },
      });
      await tx.locationHoursDay.deleteMany({ where: { locationId } });
      await tx.locationHoursDay.createMany({
        data: week.map((day) => ({ locationId, ...day })),
      });
      await this.publish(tx, locationId, location, actor, {
        week: { before: auditHoursDays(before), after: auditHoursDays(week) },
      });
    });
    return this.load(locationId, this.db);
  }

  async createOverride(
    locationId: string,
    input: HoursOverrideText,
    actor: AuditActor,
  ): Promise<HoursOverride> {
    const row = await this.write(
      'location-hours.override-create',
      locationId,
      async (tx, location) => {
        const today = TimeUtils.zonedDateStr(new Date(), location.timezone);
        const override = hoursOverrideFromInput(input, today);
        assertOverrideRoom(await this.countUpcoming(tx, locationId, today));
        const created = await tx.locationHoursOverride.create({
          data: { locationId, ...this.overrideData(override) },
          include: OVERRIDE_INCLUDE,
        });
        await this.publish(tx, locationId, location, actor, {
          override: { before: null, after: auditHoursOverride(override) },
        });
        return created;
      },
    );
    return toOverride(row);
  }

  async updateOverride(
    locationId: string,
    overrideId: string,
    input: HoursOverrideText,
    actor: AuditActor,
  ): Promise<HoursOverride> {
    const row = await this.write(
      'location-hours.override-update',
      locationId,
      async (tx, location) => {
        const today = TimeUtils.zonedDateStr(new Date(), location.timezone);
        const before = toOverride(await this.findOverride(tx, locationId, overrideId));
        const override = hoursOverrideFromInput(input, today);
        assertOverrideRoom(
          await this.countUpcoming(tx, locationId, today, overrideId),
        );
        await tx.locationHoursOverrideDay.deleteMany({ where: { overrideId } });
        const updated = await tx.locationHoursOverride.update({
          where: { id: overrideId },
          data: this.overrideData(override),
          include: OVERRIDE_INCLUDE,
        });
        await this.publish(tx, locationId, location, actor, {
          override: {
            before: auditHoursOverride(before),
            after: auditHoursOverride(override),
          },
        });
        return updated;
      },
    );
    return toOverride(row);
  }

  async deleteOverride(
    locationId: string,
    overrideId: string,
    actor: AuditActor,
  ): Promise<void> {
    await this.write(
      'location-hours.override-delete',
      locationId,
      async (tx, location) => {
        const before = toOverride(await this.findOverride(tx, locationId, overrideId));
        await tx.locationHoursOverride.delete({ where: { id: overrideId } });
        await this.publish(tx, locationId, location, actor, {
          override: { before: auditHoursOverride(before), after: null },
        });
      },
    );
  }

  /** The location row FOR UPDATE, then `body`; the hours cache is dropped after the commit. */
  private async write<T>(
    label: string,
    locationId: string,
    body: (tx: Prisma.TransactionClient, location: LockedLocation) => Promise<T>,
  ): Promise<T> {
    const result = await withTransactionRetry(label, () =>
      this.db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<LockedLocation[]>`
          SELECT "brandId", "timezone" FROM "Location"
          WHERE "id" = ${locationId} AND "deletedAt" IS NULL
          FOR UPDATE
        `;
        if (!rows.length) throw new NotFoundException('Location not found');
        return body(tx, rows[0]);
      }),
    );
    await this.cache.invalidate(CacheDependency.locationHours(locationId));
    return result;
  }

  private checkChange(
    hours: LocationHours,
    change: HoursChangeInput,
    timezone: string,
  ): HoursChange {
    if ('week' in change) return { week: hoursDaysFromInput(change.week) };
    if ('deleteOverrideId' in change) {
      this.assertKnown(hours, change.deleteOverrideId);
      return change;
    }
    const today = TimeUtils.zonedDateStr(new Date(), timezone);
    const { id, ...input } = change.override;
    if (id) this.assertKnown(hours, id);
    return { override: { ...hoursOverrideFromInput(input, today), ...(id && { id }) } };
  }

  private assertKnown(hours: LocationHours, overrideId: string): void {
    if (!hours.overrides.some((override) => override.id === overrideId))
      throw new AppException(
        ErrorCode.LOCATION_HOURS_OVERRIDE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
  }

  private async findOverride(
    tx: Prisma.TransactionClient,
    locationId: string,
    overrideId: string,
  ): Promise<OverrideRow> {
    const row = await tx.locationHoursOverride.findFirst({
      where: { id: overrideId, locationId },
      include: OVERRIDE_INCLUDE,
    });
    if (!row)
      throw new AppException(
        ErrorCode.LOCATION_HOURS_OVERRIDE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return row;
  }

  private countUpcoming(
    tx: Prisma.TransactionClient,
    locationId: string,
    today: string,
    exceptId?: string,
  ): Promise<number> {
    return tx.locationHoursOverride.count({
      where: {
        locationId,
        ...(exceptId && { id: { not: exceptId } }),
        OR: [{ dateTo: null }, { dateTo: { gte: TimeUtils.dateOnly(today) } }],
      },
    });
  }

  private overrideData(override: HoursOverrideInput) {
    return {
      dateFrom: TimeUtils.dateOnly(override.dateFrom),
      dateTo: override.dateTo ? TimeUtils.dateOnly(override.dateTo) : null,
      label: override.label,
      days: { create: override.days },
    };
  }

  private async publish(
    tx: Prisma.TransactionClient,
    locationId: string,
    location: LockedLocation,
    actor: AuditActor,
    payload: LocationHoursUpdatedPayload,
  ): Promise<void> {
    await this.publisher.publish(tx, LocationHoursUpdated, {
      brandId: location.brandId,
      locationId,
      actor,
      subject: { type: AuditEntity.LOCATION, id: locationId },
      data: { locationId },
      audit: {
        entityType: AuditEntity.LOCATION,
        entityId: locationId,
        eventType: AuditEvent.LOCATION_HOURS_UPDATED,
        actionType: AuditActionType.MODIFY,
        payload,
      },
    });
  }

  private async load(
    locationId: string,
    client: Prisma.TransactionClient,
  ): Promise<LocationHours> {
    const [week, overrides] = await Promise.all([
      client.locationHoursDay.findMany({
        where: { locationId },
        select: DAY_SELECT,
        orderBy: { weekday: 'asc' },
      }),
      client.locationHoursOverride.findMany({
        where: { locationId },
        include: OVERRIDE_INCLUDE,
        orderBy: [{ dateFrom: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);
    return { week, overrides: overrides.map(toOverride) };
  }
}

function toOverride(row: OverrideRow): HoursOverride {
  return {
    id: row.id,
    dateFrom: TimeUtils.dateOnlyStr(row.dateFrom),
    dateTo: row.dateTo ? TimeUtils.dateOnlyStr(row.dateTo) : null,
    label: row.label,
    createdAt: row.createdAt.toISOString(),
    days: row.days.map((day): HoursDay => ({ ...day })),
  };
}

function minDate(byLocation: ReadonlyMap<string, string>): string {
  return [...byLocation.values()].sort()[0];
}
