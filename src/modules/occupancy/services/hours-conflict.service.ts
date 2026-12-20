import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingOccupancyService } from '../../bookings/services/read/booking-occupancy.service.js';
import { GroupSessionOccupancyService } from '../../group-sessions/services/read/group-session-occupancy.service.js';
import { HoursChangeInput } from '../../location/hours/interfaces/hours-change-input.interface.js';
import { LocationHours } from '../../location/hours/interfaces/location-hours.interface.js';
import { LocationHoursService } from '../../location/hours/services/location-hours.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffScheduleService } from '../../staff/services/staff-schedule.service.js';
import {
  HOURS_CONFLICT_HORIZON_DAYS,
  HOURS_CONFLICT_ITEMS_LIMIT,
} from '../constants/hours-conflicts.constants.js';
import { HoursConflict } from '../interfaces/hours-conflict.interface.js';
import { HoursConflictsResult } from '../interfaces/hours-conflicts-result.interface.js';
import { HoursSessionConflict } from '../interfaces/hours-session-conflict.interface.js';
import { newlyOutsideLines } from '../rules/hours-conflicts.rules.js';

/**
 * Visits and group sessions an edit of the location hours would leave outside the working time (docs/resources-rental-tech.md, 4.3),
 * asked before the save. The week and open days of special hours touch resources only; a closed day touches
 * everyone. Nothing is moved or cancelled: the cabinet shows the list and saves anyway.
 */
@Injectable()
export class HoursConflictService {
  constructor(
    private readonly locations: LocationService,
    private readonly hours: LocationHoursService,
    private readonly schedule: StaffScheduleService,
    private readonly bookings: BookingOccupancyService,
    private readonly groupSessions: GroupSessionOccupancyService,
  ) {}

  async check(
    locationId: string,
    change: HoursChangeInput,
    now = new Date(),
  ): Promise<HoursConflictsResult> {
    const [{ timezone }, draft] = await Promise.all([
      this.locations.getLocale(locationId),
      this.hours.draft(locationId, change),
    ]);
    const today = TimeUtils.zonedDateStr(now, timezone);
    const horizon = TimeUtils.localToUtc(
      `${TimeUtils.addDaysStr(today, HOURS_CONFLICT_HORIZON_DAYS)}T00:00:00`,
      timezone,
    );
    const [visits, sessions] = await Promise.all([
      this.visits(locationId, draft, timezone, now, horizon),
      this.sessions(locationId, draft, timezone, now, horizon),
    ]);
    return {
      total: visits.length,
      items: visits.slice(0, HOURS_CONFLICT_ITEMS_LIMIT),
      sessionTotal: sessions.length,
      sessions: sessions.slice(0, HOURS_CONFLICT_ITEMS_LIMIT),
    };
  }

  private async visits(
    locationId: string,
    draft: LocationHours,
    timezone: string,
    now: Date,
    horizon: Date,
  ): Promise<HoursConflict[]> {
    const booked = await this.bookings.listUpcomingLines(
      locationId,
      now,
      horizon,
    );
    if (booked.length === 0) return [];
    const lines = booked.map((line) => {
      const date = TimeUtils.zonedDateStr(line.startAt, timezone);
      const startMinute = TimeUtils.dateToMinutes(line.startAt, timezone);
      return {
        ...line,
        date,
        startMinute,
        serviceEndMinute: startMinute + line.serviceDuration,
        endMinute:
          startMinute +
          Math.round((line.endAt.getTime() - line.startAt.getTime()) / 60_000),
      };
    });
    const today = TimeUtils.zonedDateStr(now, timezone);
    const last = lines[lines.length - 1].date;
    const [current, next] = await Promise.all([
      this.schedule.effectiveShifts(locationId, today, last),
      this.schedule.previewWorkShifts(locationId, draft, today, last),
    ]);
    const seen = new Set<string>();
    return newlyOutsideLines(lines, current, next)
      .filter((line) => {
        if (seen.has(line.bookingId)) return false;
        seen.add(line.bookingId);
        return true;
      })
      .map((line) => ({
        bookingId: line.bookingId,
        date: line.date,
        start: TimeUtils.minutesToHHmm(line.startMinute),
        end: TimeUtils.minutesToHHmm(line.endMinute),
        performerName: line.staffName,
        clientName: `${line.clientFirstName} ${line.clientLastName}`.trim(),
      }));
  }

  /** A session is working time of its own, so only a day closed for everyone touches it. */
  private async sessions(
    locationId: string,
    draft: LocationHours,
    timezone: string,
    now: Date,
    horizon: Date,
  ): Promise<HoursSessionConflict[]> {
    const sessions = await this.groupSessions.listScheduled(locationId, [
      { staffId: null, startAt: now, endAt: horizon },
    ]);
    if (sessions.length === 0) return [];
    const dateOf = (instant: Date) => TimeUtils.zonedDateStr(instant, timezone);
    const from = dateOf(sessions[0].startAt);
    const to = dateOf(sessions[sessions.length - 1].startAt);
    const closedNow = new Set(
      await this.hours.closedDates(locationId, from, to),
    );
    const closing = new Set(
      this.hours
        .byDate(draft, from, to)
        .filter(({ date, closed }) => closed && !closedNow.has(date))
        .map(({ date }) => date),
    );
    return sessions
      .filter((session) => closing.has(dateOf(session.startAt)))
      .map((session) => ({
        groupSessionId: session.id,
        date: dateOf(session.startAt),
        start: TimeUtils.minutesToHHmm(
          TimeUtils.dateToMinutes(session.startAt, timezone),
        ),
        end: TimeUtils.minutesToHHmm(
          TimeUtils.dateToMinutes(session.endAt, timezone),
        ),
        title: session.serviceTitle,
        staffName: session.staffName,
      }));
  }
}
