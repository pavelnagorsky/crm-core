import { Injectable } from '@nestjs/common';
import { Prisma, StaffKind, StaffShift, StaffStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LocationHours } from '../../location/hours/interfaces/location-hours.interface.js';
import { LocationHoursService } from '../../location/hours/services/location-hours.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { STAFF_SCHEDULE_CACHE } from '../cache/staff-schedule.cache.js';
import { ShiftRow } from '../interfaces/shift-row.interface.js';
import { StaffScheduleSnapshot } from '../interfaces/staff-schedule-snapshot.interface.js';
import { WorkShiftStaff } from '../interfaces/work-shift-staff.interface.js';
import { WorkShift } from '../interfaces/work-shift.interface.js';
import { resolveWorkShifts } from '../rules/work-shifts.rules.js';
import { StaffService } from './staff.service.js';

const SHIFT_ROW_SELECT = {
  staffId: true,
  date: true,
  startMinute: true,
  endMinute: true,
} satisfies Prisma.StaffShiftSelect;

/**
 * When performers work (docs/resources-rental-tech.md, 4.2): own shifts, the location hours for resources and the
 * closed dates, as `WorkShift`. Slots, the calendar, occupancy and price maps read shifts only here.
 */
@Injectable()
export class StaffScheduleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cache: AppCacheService,
    private readonly locations: LocationService,
    private readonly hours: LocationHoursService,
    private readonly staff: StaffService,
  ) {}

  /**
   * Work of the location's performers (or `staffIds`) from `from` to `to`, YYYY-MM-DD inclusive. `tx` reads
   * everything fresh inside the write transaction (the re-check under the slot locks); `cached` serves slot lists
   * of the booking window from the schedule cache.
   */
  async effectiveShifts(
    locationId: string,
    from: string,
    to: string,
    options: {
      staffIds?: readonly string[];
      tx?: Prisma.TransactionClient;
      cached?: boolean;
    } = {},
  ): Promise<WorkShift[]> {
    const { staffIds, tx, cached } = options;
    if (staffIds?.length === 0 || from > to) return [];
    if (cached && !tx && this.cache.enabled) {
      const fromCache = await this.cachedShifts(locationId, from, to, staffIds);
      if (fromCache) return fromCache;
    }
    const client = tx ?? this.db;
    const [shifts, staff, hours] = await Promise.all([
      this.loadShifts(client, locationId, from, to, staffIds),
      this.loadStaff(client, locationId, staffIds),
      this.hours.read(locationId, tx),
    ]);
    return resolveWorkShifts({ shifts, staff, days: this.hours.byDate(hours, from, to) });
  }

  /** The same rule with hours not saved yet: what an edit of the hours would leave. */
  async previewWorkShifts(
    locationId: string,
    hours: LocationHours,
    from: string,
    to: string,
  ): Promise<WorkShift[]> {
    if (from > to) return [];
    const [shifts, staff] = await Promise.all([
      this.loadShifts(this.db, locationId, from, to),
      this.loadStaff(this.db, locationId),
    ]);
    return resolveWorkShifts({ shifts, staff, days: this.hours.byDate(hours, from, to) });
  }

  /** Stored shifts of people, for payroll: hours by shift, whatever the location hours say. */
  listPeopleShifts(
    locationId: string,
    from: Date,
    to: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffShift[]> {
    return (tx ?? this.db).staffShift.findMany({
      where: {
        staff: {
          locationId,
          location: ACTIVE_LOCATION_WHERE,
          kind: StaffKind.PERSON,
        },
        date: { gte: from, lte: to },
      },
      orderBy: [{ date: 'asc' }, { staffId: 'asc' }],
    });
  }

  /** From the cached window, or null when the range leaves it. */
  private async cachedShifts(
    locationId: string,
    from: string,
    to: string,
    staffIds: readonly string[] | undefined,
  ): Promise<WorkShift[] | null> {
    const location = await this.locations.getBookingSettings(locationId);
    const window = this.scheduleWindow(location);
    if (from < window.coveredFrom || to > window.coveredTo) return null;
    const snapshot = await this.cache.getOrLoad(
      STAFF_SCHEDULE_CACHE,
      { locationId, brandId: location.brandId },
      () => this.loadScheduleWindow(locationId),
    );
    if (from < snapshot.coveredFrom || to > snapshot.coveredTo) return null;
    const [directory, hours] = await Promise.all([
      this.staff.listActiveWithServices(locationId),
      this.hours.read(locationId),
    ]);
    const selected = staffIds ? new Set(staffIds) : null;
    // The directory lists only active performers.
    const staff: WorkShiftStaff[] = directory
      .filter((member) => !selected || selected.has(member.id))
      .map(({ id, kind }) => ({ id, kind, status: StaffStatus.ACTIVE }));
    return resolveWorkShifts({
      shifts: snapshot.shifts.filter(
        (shift) => shift.date >= from && shift.date <= to,
      ),
      days: this.hours.byDate(hours, from, to),
      staff,
    });
  }

  private scheduleWindow(location: {
    timezone: string;
    advanceBookingWindowDays: number;
  }) {
    const today = TimeUtils.zonedDateStr(new Date(), location.timezone);
    const days = Math.max(1, location.advanceBookingWindowDays);
    return {
      coveredFrom: today,
      coveredTo: TimeUtils.addDaysStr(today, days - 1),
    };
  }

  private async loadScheduleWindow(
    locationId: string,
  ): Promise<StaffScheduleSnapshot> {
    const location = await this.locations.getBookingSettings(locationId);
    const { coveredFrom, coveredTo } = this.scheduleWindow(location);
    const rows = await this.db.staffShift.findMany({
      where: {
        staff: {
          locationId,
          location: ACTIVE_LOCATION_WHERE,
          status: StaffStatus.ACTIVE,
        },
        date: {
          gte: TimeUtils.dateOnly(coveredFrom),
          lte: TimeUtils.dateOnly(coveredTo),
        },
      },
      select: SHIFT_ROW_SELECT,
      orderBy: [{ date: 'asc' }, { staffId: 'asc' }],
    });
    return {
      timezone: location.timezone,
      coveredFrom,
      coveredTo,
      shifts: rows.map(toShiftRow),
    };
  }

  private async loadShifts(
    client: Prisma.TransactionClient,
    locationId: string,
    from: string,
    to: string,
    staffIds?: readonly string[],
  ): Promise<ShiftRow[]> {
    const rows = await client.staffShift.findMany({
      where: {
        staff: { locationId, location: ACTIVE_LOCATION_WHERE },
        ...(staffIds && { staffId: { in: [...staffIds] } }),
        date: { gte: TimeUtils.dateOnly(from), lte: TimeUtils.dateOnly(to) },
      },
      select: SHIFT_ROW_SELECT,
    });
    return rows.map(toShiftRow);
  }

  private loadStaff(
    client: Prisma.TransactionClient,
    locationId: string,
    staffIds?: readonly string[],
  ): Promise<WorkShiftStaff[]> {
    return client.staff.findMany({
      where: {
        locationId,
        location: ACTIVE_LOCATION_WHERE,
        ...(staffIds && { id: { in: [...staffIds] } }),
      },
      select: { id: true, kind: true, status: true },
    });
  }
}

function toShiftRow(row: Prisma.StaffShiftGetPayload<{ select: typeof SHIFT_ROW_SELECT }>): ShiftRow {
  return {
    staffId: row.staffId,
    date: TimeUtils.dateOnlyStr(row.date),
    startMinute: row.startMinute,
    endMinute: row.endMinute,
  };
}
