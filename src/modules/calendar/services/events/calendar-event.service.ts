import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CalendarEvent,
  CalendarEventRepeatType,
  CalendarEventType,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import {
  auditSnapshot,
  auditSnapshotChanges,
} from '../../../audit/utils/audit-snapshot.js';
import { DomainEventType } from '../../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import {
  CalendarBlockCreated,
  CalendarBlockDeleted,
  CalendarBlockMoved,
  CalendarBlockUpdated,
} from '../../events/calendar-block.events.js';
import { CalendarBlockEventData } from '../../interfaces/calendar-block-event-data.interface.js';
import { CreateCalendarEventDto } from '../../dto/create-calendar-event.dto.js';
import { DeleteCalendarEventDto } from '../../dto/delete-calendar-event.dto.js';
import { MoveCalendarEventDto } from '../../dto/move-calendar-event.dto.js';
import { UpdateCalendarEventDto } from '../../dto/update-calendar-event.dto.js';
import { occurrenceInterval } from '../../rules/occurrence-interval.js';

@Injectable()
export class CalendarEventService {
  constructor(
    private readonly db: DatabaseService,
    private readonly publisher: DomainEventPublisher,
    private readonly locations: LocationService,
  ) {}

  async create(
    locationId: string,
    dto: CreateCalendarEventDto,
    actor: AuditActor,
  ): Promise<CalendarEvent[]> {
    const staffIds = dto.staffIds?.length ? dto.staffIds : [null];
    const times = await this.instants(locationId, dto);
    return this.db.$transaction(async (tx) => {
      const events: CalendarEvent[] = [];
      for (const staffId of staffIds) {
        const event = await tx.calendarEvent.create({
          data: {
            ...this.buildEventData(locationId, dto, times, staffId),
            createdByUserId: actor.id ?? null,
          },
        });
        await this.record(
          tx,
          CalendarBlockCreated,
          AuditEvent.CALENDAR_BLOCK_CREATED,
          null,
          event,
          actor,
        );
        events.push(event);
      }
      return events;
    });
  }

  async update(
    locationId: string,
    eventId: string,
    dto: UpdateCalendarEventDto,
    actor: AuditActor,
  ): Promise<CalendarEvent> {
    const event = await this.findInLocation(locationId, eventId);
    const times = await this.instants(event.locationId, dto);
    if (!dto.thisOnly) {
      return this.db.$transaction(async (tx) => {
        const updated = await tx.calendarEvent.update({
          where: { id: eventId },
          data: this.buildEventData(
            event.locationId,
            dto,
            times,
            dto.staffId !== undefined ? dto.staffId : event.staffId,
          ),
        });
        await this.record(
          tx,
          CalendarBlockUpdated,
          AuditEvent.CALENDAR_BLOCK_UPDATED,
          event,
          updated,
          actor,
        );
        return updated;
      });
    }
    const updated = await this.db.$transaction(async (tx) => {
      const occurrenceDate = new Date(dto.occurrenceDate!);
      await tx.calendarEventCancelledOccurrence.upsert({
        where: { eventId_occurrenceDate: { eventId, occurrenceDate } },
        create: { eventId, occurrenceDate },
        update: {},
      });
      const created = await tx.calendarEvent.create({
        data: {
          ...this.buildEventData(
            event.locationId,
            dto,
            times,
            dto.staffId !== undefined ? dto.staffId : event.staffId,
          ),
          repeatType: CalendarEventRepeatType.NONE,
          daysMask: null,
          repeatUntil: null,
          createdByUserId: event.createdByUserId,
        },
      });
      await this.record(
        tx,
        CalendarBlockUpdated,
        AuditEvent.CALENDAR_BLOCK_UPDATED,
        event,
        created,
        actor,
        dto.occurrenceDate,
      );
      return created;
    });
    return updated;
  }

  async delete(
    locationId: string,
    eventId: string,
    dto: DeleteCalendarEventDto,
    actor: AuditActor,
  ): Promise<void> {
    const event = await this.findInLocation(locationId, eventId);
    if (dto.thisOnly) {
      const occurrenceDate = new Date(dto.occurrenceDate!);
      const { timezone } = await this.locations.getLocale(locationId);
      await this.db.$transaction(async (tx) => {
        const cancellation =
          await tx.calendarEventCancelledOccurrence.createMany({
            data: [{ eventId, occurrenceDate }],
            skipDuplicates: true,
          });
        if (cancellation.count === 0) return;
        await this.record(
          tx,
          CalendarBlockDeleted,
          AuditEvent.CALENDAR_BLOCK_DELETED,
          event,
          null,
          actor,
          dto.occurrenceDate,
          occurrenceInterval(event, dto.occurrenceDate!, timezone),
        );
      });
      return;
    }
    await this.db.$transaction(async (tx) => {
      await tx.calendarEvent.delete({ where: { id: eventId } });
      await this.record(
        tx,
        CalendarBlockDeleted,
        AuditEvent.CALENDAR_BLOCK_DELETED,
        event,
        null,
        actor,
      );
    });
  }

  async findInLocation(
    locationId: string,
    eventId: string,
  ): Promise<CalendarEvent> {
    const event = await this.db.calendarEvent.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: eventId, locationId },
    });
    if (!event) throw new NotFoundException('Calendar event not found');
    return event;
  }

  async moveOccurrence(
    locationId: string,
    eventId: string,
    dto: MoveCalendarEventDto,
    actor: AuditActor,
  ): Promise<CalendarEvent> {
    const event = await this.findInLocation(locationId, eventId);
    const { startDateTime, endDateTime } = await this.instants(
      event.locationId,
      dto,
    );
    if (!dto.thisOnly) {
      return this.db.$transaction(async (tx) => {
        const updated = await tx.calendarEvent.update({
          where: { id: eventId },
          data: { startDateTime, endDateTime },
        });
        await this.record(
          tx,
          CalendarBlockMoved,
          AuditEvent.CALENDAR_BLOCK_MOVED,
          event,
          updated,
          actor,
        );
        return updated;
      });
    }
    const occurrenceDate = new Date(dto.occurrenceDate!);
    const updated = await this.db.$transaction(async (tx) => {
      await tx.calendarEventCancelledOccurrence.upsert({
        where: { eventId_occurrenceDate: { eventId, occurrenceDate } },
        create: { eventId, occurrenceDate },
        update: {},
      });
      const created = await tx.calendarEvent.create({
        data: {
          locationId: event.locationId,
          staffId: event.staffId,
          type: CalendarEventType.BLOCK,
          reason: event.reason,
          title: event.title,
          notes: event.notes,
          repeatType: CalendarEventRepeatType.NONE,
          startDateTime,
          endDateTime,
          daysMask: null,
          repeatUntil: null,
          createdByUserId: event.createdByUserId,
        },
      });
      await this.record(
        tx,
        CalendarBlockMoved,
        AuditEvent.CALENDAR_BLOCK_MOVED,
        event,
        created,
        actor,
        dto.occurrenceDate,
      );
      return created;
    });
    return updated;
  }

  /**
   * One event per block fact. A block that moves between masters has two journal rows (the
   * new and the previous master), and the publisher writes one, so each row is published on its own.
   */
  private async record(
    tx: Prisma.TransactionClient,
    type: DomainEventType<CalendarBlockEventData>,
    eventType: AuditEvent,
    before: CalendarEvent | null,
    after: CalendarEvent | null,
    actor: AuditActor,
    occurrenceDate?: string | null,
    occurrence?: { startDateTime: Date; endDateTime: Date },
  ): Promise<void> {
    const event = after ?? before!;
    const interval = occurrence ?? event;
    const fields = [
      'staffId',
      'title',
      'reason',
      'notes',
      'repeatType',
      'startDateTime',
      'endDateTime',
      'daysMask',
      'repeatUntil',
    ] as const satisfies readonly (keyof CalendarEvent)[];
    const changes =
      before && after
        ? auditSnapshotChanges(
            auditSnapshot(before, fields),
            auditSnapshot(after, fields),
          )
        : undefined;
    if (before && after && !occurrenceDate && changes?.length === 0) return;
    const targets = new Map<
      string,
      { entityType: AuditEntity; entityId: string }
    >();
    const currentTarget = {
      entityType: event.staffId ? AuditEntity.STAFF : AuditEntity.CALENDAR,
      entityId: event.staffId ?? before?.id ?? event.id,
    };
    targets.set(
      `${currentTarget.entityType}:${currentTarget.entityId}`,
      currentTarget,
    );
    if (before) {
      const previousTarget = {
        entityType: before.staffId ? AuditEntity.STAFF : AuditEntity.CALENDAR,
        entityId: before.staffId ?? before.id,
      };
      targets.set(
        `${previousTarget.entityType}:${previousTarget.entityId}`,
        previousTarget,
      );
    }
    for (const target of targets.values())
      await this.publisher.publish(tx, type, {
        locationId: event.locationId,
        actor,
        subject: { type: AuditEntity.CALENDAR, id: event.id },
        data: {
          eventId: event.id,
          staffId: event.staffId,
          occurrenceDate: occurrenceDate ?? null,
          startAt: interval.startDateTime.toISOString(),
          endAt: interval.endDateTime.toISOString(),
          repeating:
            !occurrenceDate &&
            event.repeatType !== CalendarEventRepeatType.NONE,
        },
        audit: {
          ...target,
          eventType,
          actionType:
            before == null
              ? AuditActionType.CREATE
              : after == null
                ? AuditActionType.DELETE
                : AuditActionType.MODIFY,
          payload: {
            title: event.title ?? 'Блокировка',
            changes:
              changes ??
              Object.entries(auditSnapshot(event, fields)).map(
                ([field, value]) => ({
                  field,
                  from: before == null ? '—' : (value ?? '—'),
                  to: after == null ? '—' : (value ?? '—'),
                }),
              ),
            occurrenceDate: occurrenceDate ?? undefined,
          },
        },
      });
  }

  /** The API takes the block in the location wall time; the table keeps instants. */
  private async instants(
    locationId: string,
    dto: { startDateTime: string; endDateTime: string },
  ): Promise<{ startDateTime: Date; endDateTime: Date }> {
    const { timezone } = await this.locations.getLocale(locationId);
    return {
      startDateTime: TimeUtils.localToUtc(dto.startDateTime, timezone),
      endDateTime: TimeUtils.localToUtc(dto.endDateTime, timezone),
    };
  }

  private buildEventData(
    locationId: string,
    dto: CreateCalendarEventDto | UpdateCalendarEventDto,
    times: { startDateTime: Date; endDateTime: Date },
    staffId?: string | null,
  ): Prisma.CalendarEventUncheckedCreateInput {
    return {
      locationId,
      staffId: staffId ?? null,
      type: CalendarEventType.BLOCK,
      reason: dto.reason ?? null,
      title: dto.title ?? null,
      notes: dto.notes ?? null,
      repeatType: dto.repeatType,
      startDateTime: times.startDateTime,
      endDateTime: times.endDateTime,
      daysMask: dto.daysMask ?? null,
      repeatUntil: dto.repeatUntil ? new Date(dto.repeatUntil) : null,
    };
  }
}
