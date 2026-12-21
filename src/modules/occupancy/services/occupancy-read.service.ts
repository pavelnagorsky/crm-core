import { Injectable } from '@nestjs/common';
import { LocationFeature } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingOccupancyService } from '../../bookings/services/read/booking-occupancy.service.js';
import { CalendarFacade } from '../../calendar/calendar.facade.js';
import { GroupSessionOccupancyService } from '../../group-sessions/services/read/group-session-occupancy.service.js';
import { OccupancyCalculator } from '../calculators/occupancy.calculator.js';
import { CalendarLoadDay } from '../interfaces/calendar-load-day.interface.js';
import { CalendarLoadResult } from '../interfaces/calendar-load-result.interface.js';
import { CalendarLoadStaffDay } from '../interfaces/calendar-load-staff-day.interface.js';
import { GroupLoad } from '../interfaces/group-load.interface.js';
import { CalendarLoadWindow } from '../interfaces/calendar-load-window.interface.js';
import { OccupancyRangeResult } from '../interfaces/occupancy-range-result.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { StaffService } from '../../staff/services/staff.service.js';

@Injectable()
export class OccupancyReadService {
  constructor(
    private readonly calendar: CalendarFacade,
    private readonly bookings: BookingOccupancyService,
    private readonly locations: LocationService,
    private readonly calculator: OccupancyCalculator,
    private readonly staff: StaffService,
    private readonly groupSessions: GroupSessionOccupancyService,
  ) {}

  /**
   * Load of the scope. Without `staffIds` the scope picks the cards; without a scope the location does: PEOPLE, so
   * resources (they work by the location hours) never add capacity, and RESOURCES where people take no bookings.
   * Explicit `staffIds` are used as given.
   */
  async calculateRange(
    locationId: string,
    from: string,
    to: string,
    staffIds?: readonly string[],
    scope?: StaffScope,
  ): Promise<OccupancyRangeResult> {
    const scopedIds = staffIds ?? (await this.idsOf(locationId, scope));
    const [locale, settings] = await Promise.all([
      this.locations.getLocale(locationId),
      this.locations.getBookingSettings(locationId),
    ]);
    const startAt = TimeUtils.localToUtc(`${from}T00:00:00`, locale.timezone);
    const endAt = TimeUtils.localToUtc(
      `${TimeUtils.addDaysStr(to, 1)}T00:00:00`,
      locale.timezone,
    );
    const [working, booked, groups] = await Promise.all([
      this.calendar.workingIntervals(locationId, from, to, scopedIds),
      this.bookings.listLoad(locationId, scopedIds, startAt, endAt),
      this.groupLoad(locationId, scopedIds, startAt, endAt),
    ]);
    return {
      result: this.calculator.calculate(
        working,
        booked,
        groups,
        from,
        to,
        locale.timezone,
      ),
      timezone: locale.timezone,
      slotIntervalMinutes: settings.slotIntervalMinutes,
    };
  }

  /** Undefined: everyone who takes bookings. */
  private async idsOf(
    locationId: string,
    scope?: StaffScope,
  ): Promise<string[] | undefined> {
    const chosen = scope ?? (await this.mainScope(locationId));
    return chosen === StaffScope.PERFORMERS
      ? undefined
      : this.staff.idsInLocation(locationId, chosen);
  }

  private async mainScope(locationId: string): Promise<StaffScope> {
    const features = (await this.locations.findFeatures([locationId])).get(
      locationId,
    );
    return features?.includes(LocationFeature.PEOPLE) === false
      ? StaffScope.RESOURCES
      : StaffScope.PEOPLE;
  }

  private async groupLoad(
    locationId: string,
    staffIds: readonly string[] | undefined,
    startAt: Date,
    endAt: Date,
  ): Promise<GroupLoad> {
    const [sessions, groupOnlyStaffIds] = await Promise.all([
      this.groupSessions.listScheduled(
        locationId,
        (staffIds ?? [null]).map((staffId) => ({ staffId, startAt, endAt })),
      ),
      this.staff.groupOnlyStaffIds(locationId),
    ]);
    const taken = await this.bookings.sessionSeats(
      sessions.map((session) => session.id),
    );
    return {
      sessions: sessions.map((session) => ({
        ...session,
        seatsTaken: taken.get(session.id)?.seats ?? 0,
      })),
      groupOnlyStaffIds,
    };
  }

  async calendarLoad(
    locationId: string,
    from: string,
    to: string,
    staffIds: readonly string[] | undefined,
    now: Date,
    includeServicesTotal: boolean,
    scope?: StaffScope,
  ): Promise<CalendarLoadResult> {
    const { result, timezone, slotIntervalMinutes } = await this.calculateRange(
      locationId,
      from,
      to,
      staffIds,
      scope,
    );
    const today = TimeUtils.zonedDateStr(now, timezone);
    const currentMinute = TimeUtils.dateToMinutes(now, timezone);
    const dates = TimeUtils.enumerateDates(from, to);
    const days: CalendarLoadDay[] = dates.map((date) => {
      const metrics = result.byDay[date];
      const staff = Object.entries(result.staffDays).map(
        ([staffId, byDate]): CalendarLoadStaffDay => {
          const value = byDate[date];
          const working = value?.workingIntervals ?? [];
          const freeCandidates =
            date < today ? [] : (value?.freeIntervals ?? []);
          const free = freeCandidates
            .map((interval) => ({
              start: Math.max(
                interval.start,
                date === today ? currentMinute : 0,
              ),
              end: interval.end,
            }))
            .filter(
              (interval) =>
                interval.end - interval.start >= slotIntervalMinutes,
            );
          return {
            staffId,
            shiftStart: working.length
              ? TimeUtils.minutesToHHmm(working[0].start)
              : null,
            shiftEnd: working.length
              ? TimeUtils.minutesToHHmm(working.at(-1)!.end)
              : null,
            workMinutes: value?.capacityMinutes ?? 0,
            busyMinutes: value?.bookedMinutes ?? 0,
            loadPercent: Math.round(value?.pct ?? 0),
            sessionCount: value?.sessionCount ?? 0,
            sessionMinutes: value?.sessionMinutes ?? 0,
            seats: value?.seats ?? 0,
            seatsTaken: value?.seatsTaken ?? 0,
            freeWindows: free.map((interval) => this.toWindow(interval)),
          };
        },
      );
      const freeWindows = staff.flatMap((member) => member.freeWindows);
      return {
        date,
        workMinutes: metrics.capacityMinutes,
        busyMinutes: metrics.bookedMinutes,
        loadPercent: Math.round(metrics.pct),
        sessionCount: metrics.sessionCount,
        seats: metrics.seats,
        seatsTaken: metrics.seatsTaken,
        bookingCount: metrics.bookingCount,
        servicesTotal: includeServicesTotal ? metrics.servicesTotal : null,
        freeMinutesFromNow: freeWindows.reduce(
          (total, window) => total + window.minutes,
          0,
        ),
        longestWindow: freeWindows.reduce(
          (longest, window) => Math.max(longest, window.minutes),
          0,
        ),
        staff,
      };
    });
    return { from, to, timezone, days };
  }

  private toWindow(interval: {
    start: number;
    end: number;
  }): CalendarLoadWindow {
    return {
      start: TimeUtils.minutesToHHmm(interval.start),
      end: TimeUtils.minutesToHHmm(interval.end),
      minutes: interval.end - interval.start,
    };
  }
}
