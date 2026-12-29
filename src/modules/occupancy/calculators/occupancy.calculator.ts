import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingLoadInterval } from '../../bookings/interfaces/booking-load-interval.interface.js';
import { WorkingIntervals } from '../../calendar/interfaces/working-intervals.interface.js';
import { DayBounds } from '../../calendar/calculators/day-bounds.js';
import { Interval } from '../../calendar/interfaces/calendar-types.interface.js';
import { GroupLoad } from '../interfaces/group-load.interface.js';
import { LoadAmount } from '../interfaces/load-amount.interface.js';
import { OccupancyCalculationResult } from '../interfaces/occupancy-calculation-result.interface.js';
import { OccupancyDayMetrics } from '../interfaces/occupancy-day-metrics.interface.js';
import { OccupancyMetrics } from '../interfaces/occupancy-metrics.interface.js';
import { OccupancyStaffDay } from '../interfaces/occupancy-staff-day.interface.js';
import { SessionLoad } from '../interfaces/session-load.interface.js';
import { SessionPiece } from '../interfaces/session-piece.interface.js';
import {
  intersectIntervals,
  mergeIntervals,
  subtractIntervals,
  totalMinutes,
} from '../utils/interval-sets.js';
import {
  addLoad,
  addLoadTo,
  HourLoads,
  noLoad,
  sessionAmount,
  toMetrics,
} from './load-accumulators.js';

type DayTotals = {
  ids: Set<string>;
  amount: number;
  sessions: number;
  seats: number;
  seatsTaken: number;
};

/**
 * Pure load calculation shared by operational load and analytics reports. Visits load the shift by time; a group
 * session is working time of its own, loaded by the seats taken (docs/companies-groups-tech.md, 4.2).
 */
export class OccupancyCalculator {
  calculate(
    working: WorkingIntervals,
    bookings: readonly BookingLoadInterval[],
    groups: GroupLoad,
    from: string,
    to: string,
    timezone: string,
  ): OccupancyCalculationResult {
    const dates = TimeUtils.enumerateDates(from, to);
    const requestedDates = new Set(dates);
    const bounds = new DayBounds(timezone);
    const visits = bookings.filter((item) => item.groupSessionId === null);
    const staffIds = new Set([
      ...working.keys(),
      ...bookings.map((booking) => booking.staffId),
      ...groups.sessions.map((session) => session.staffId),
    ]);
    const visitPieces = this.pieces(
      visits,
      requestedDates,
      bounds,
      (_, interval) => interval,
    );
    const sessionPieces = this.pieces<SessionLoad, SessionPiece>(
      groups.sessions,
      requestedDates,
      bounds,
      ({ seats, seatsTaken }, interval) => ({ interval, seats, seatsTaken }),
    );
    const dayTotals = this.totals(
      bookings,
      groups.sessions,
      requestedDates,
      timezone,
      () => '',
    ).get('');
    const staffTotals = this.totals(
      bookings,
      groups.sessions,
      requestedDates,
      timezone,
      (item) => item.staffId,
    );

    const days = new Map<string, LoadAmount>();
    const weeks = new Map<string, LoadAmount>();
    const months = new Map<string, LoadAmount>();
    const staff = new Map<string, LoadAmount>();
    const staffWeeks = new Map<string, Map<string, LoadAmount>>();
    const hours = new HourLoads();
    const staffDays: Record<string, Record<string, OccupancyStaffDay>> = {};
    for (const date of dates) {
      addLoadTo(days, date, noLoad());
      addLoadTo(weeks, weekStart(date), noLoad());
      addLoadTo(months, date.slice(0, 7), noLoad());
    }

    for (const staffId of staffIds) {
      const groupOnly = groups.groupOnlyStaffIds.has(staffId);
      const byWeek = new Map<string, LoadAmount>();
      staffDays[staffId] = {};
      for (const date of dates) {
        const shift = mergeIntervals(working.get(staffId)?.get(date) ?? []);
        const visited = intersectIntervals(
          shift,
          mergeIntervals(visitPieces.get(staffId)?.get(date) ?? []),
        );
        const sessions = sessionPieces.get(staffId)?.get(date) ?? [];
        const inSessions = mergeIntervals(
          sessions.map((session) => session.interval),
        );
        const visitTime = groupOnly ? [] : subtractIntervals(shift, inSessions);
        const load = this.dayLoad(
          hours,
          date,
          visitTime,
          intersectIntervals(visitTime, visited),
          sessions,
        );
        addLoadTo(days, date, load);
        addLoadTo(weeks, weekStart(date), load);
        addLoadTo(months, date.slice(0, 7), load);
        addLoadTo(staff, staffId, load);
        addLoadTo(byWeek, weekStart(date), load);
        staffDays[staffId][date] = {
          ...dayMetrics(load, staffTotals.get(staffId)?.get(date)),
          workingIntervals: shift,
          freeIntervals: subtractIntervals(
            shift,
            mergeIntervals([...visited, ...inSessions]),
          ),
        };
      }
      staffWeeks.set(staffId, byWeek);
    }

    const total = noLoad();
    for (const value of days.values()) addLoad(total, value);
    return {
      summary: toMetrics(total),
      total,
      byDay: Object.fromEntries(
        dates.map((date) => [
          date,
          dayMetrics(days.get(date), dayTotals?.get(date)),
        ]),
      ),
      byWeek: toRecord(weeks),
      byMonth: toRecord(months),
      byHour: toRecord(hours.byHour),
      byHourOfWeek: toRecord(hours.byHourOfWeek),
      byStaff: toRecord(staff),
      byStaffWeek: Object.fromEntries(
        [...staffWeeks].map(([staffId, byWeek]) => [staffId, toRecord(byWeek)]),
      ),
      staffDays,
    };
  }

  /** The load of one staff member on one day, also spread over its hours. */
  private dayLoad(
    hours: HourLoads,
    date: string,
    visitTime: Interval[],
    visited: Interval[],
    sessions: readonly SessionPiece[],
  ): LoadAmount {
    const load = noLoad();
    const add = (
      intervals: Interval[],
      amountOf: (minutes: number) => LoadAmount,
    ) => {
      addLoad(load, amountOf(totalMinutes(intervals)));
      hours.add(date, intervals, amountOf);
    };
    add(visitTime, (capacityMinutes) => ({ ...noLoad(), capacityMinutes }));
    add(visited, (bookedMinutes) => ({ ...noLoad(), bookedMinutes }));
    for (const { interval, seats, seatsTaken } of sessions)
      add([interval], (minutes) => sessionAmount(minutes, seats, seatsTaken));
    return load;
  }

  /** The parts of each item on the requested days, by staff member and day. */
  private pieces<T extends { staffId: string; startAt: Date; endAt: Date }, P>(
    items: readonly T[],
    dates: ReadonlySet<string>,
    bounds: DayBounds,
    toPiece: (item: T, interval: Interval) => P,
  ): Map<string, Map<string, P[]>> {
    const index = new Map<string, Map<string, P[]>>();
    for (const item of items) {
      const byDate = index.get(item.staffId) ?? new Map<string, P[]>();
      for (const piece of bounds.pieces(item.startAt, item.endAt, dates)) {
        const list = byDate.get(piece.date) ?? [];
        list.push(toPiece(item, piece.interval));
        byDate.set(piece.date, list);
      }
      index.set(item.staffId, byDate);
    }
    return index;
  }

  /** Bookings, their money and the seats of sessions by the day they start, under the key of `keyOf`. */
  private totals(
    bookings: readonly BookingLoadInterval[],
    sessions: readonly SessionLoad[],
    dates: ReadonlySet<string>,
    timezone: string,
    keyOf: (item: { staffId: string }) => string,
  ): Map<string, Map<string, DayTotals>> {
    const result = new Map<string, Map<string, DayTotals>>();
    const of = (item: { staffId: string; startAt: Date }): DayTotals | null => {
      const date = TimeUtils.zonedDateStr(item.startAt, timezone);
      if (!dates.has(date)) return null;
      const byDate = result.get(keyOf(item)) ?? new Map<string, DayTotals>();
      const totals = byDate.get(date) ?? noTotals();
      byDate.set(date, totals);
      result.set(keyOf(item), byDate);
      return totals;
    };
    for (const booking of bookings) {
      const totals = of(booking);
      if (!totals) continue;
      totals.ids.add(booking.bookingId);
      totals.amount += Number(booking.serviceAmount.toString());
    }
    for (const session of sessions) {
      const totals = of(session);
      if (!totals) continue;
      totals.sessions += 1;
      totals.seats += session.seats;
      totals.seatsTaken += session.seatsTaken;
    }
    return result;
  }
}

function noTotals(): DayTotals {
  return { ids: new Set(), amount: 0, sessions: 0, seats: 0, seatsTaken: 0 };
}

function dayMetrics(
  load: LoadAmount | undefined,
  totals: DayTotals = noTotals(),
): OccupancyDayMetrics {
  return {
    ...toMetrics(load),
    bookingCount: totals.ids.size,
    servicesTotal: totals.amount,
    sessionCount: totals.sessions,
    sessionMinutes: load?.sessionMinutes ?? 0,
    seats: totals.seats,
    seatsTaken: totals.seatsTaken,
  };
}

function toRecord(
  values: ReadonlyMap<string, LoadAmount>,
): Record<string, OccupancyMetrics> {
  return Object.fromEntries(
    [...values].map(([key, value]) => [key, toMetrics(value)]),
  );
}

function weekStart(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return TimeUtils.addDaysStr(date, 1 - TimeUtils.isoWeekday(year, month, day));
}
