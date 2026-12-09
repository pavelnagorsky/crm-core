import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingLoadInterval } from '../../bookings/interfaces/booking-load-interval.interface.js';
import { WorkingIntervals } from '../../calendar/interfaces/working-intervals.interface.js';
import { DayBounds } from '../../calendar/calculators/day-bounds.js';
import { Interval } from '../../calendar/interfaces/calendar-types.interface.js';
import { OccupancyCalculationResult } from '../interfaces/occupancy-calculation-result.interface.js';
import { OccupancyDayMetrics } from '../interfaces/occupancy-day-metrics.interface.js';
import { OccupancyMetrics } from '../interfaces/occupancy-metrics.interface.js';
import { OccupancyStaffDay } from '../interfaces/occupancy-staff-day.interface.js';

type MetricAccumulator = { capacityMinutes: number; bookedMinutes: number };

/** Pure time calculation shared by operational load and analytics reports. */
export class OccupancyCalculator {
  calculate(
    working: WorkingIntervals,
    bookings: readonly BookingLoadInterval[],
    from: string,
    to: string,
    timezone: string,
  ): OccupancyCalculationResult {
    const dates = TimeUtils.enumerateDates(from, to);
    const requestedDates = new Set(dates);
    const bounds = new DayBounds(timezone);
    const staffIds = [
      ...new Set([
        ...working.keys(),
        ...bookings.map((booking) => booking.staffId),
      ]),
    ];
    const bookedByStaffDate = this.indexBookings(
      bookings,
      requestedDates,
      bounds,
    );
    const bookingAmountsByDate = this.indexBookingAmounts(
      bookings,
      dates,
      timezone,
    );
    const bookingAmountsByStaffDate = this.indexBookingAmountsByStaff(
      bookings,
      dates,
      timezone,
    );
    const dayAccumulators = new Map<string, MetricAccumulator>();
    const weekAccumulators = new Map<string, MetricAccumulator>();
    const monthAccumulators = new Map<string, MetricAccumulator>();
    const hourAccumulators = new Map<string, MetricAccumulator>();
    const hourOfWeekAccumulators = this.emptyHoursOfWeek();
    const staffAccumulators = new Map<string, MetricAccumulator>();
    const staffWeekAccumulators = new Map<string, Map<string, MetricAccumulator>>();
    const staffDays: Record<string, Record<string, OccupancyStaffDay>> = {};

    for (const date of dates) {
      this.add(dayAccumulators, date, 0, 0);
      this.add(weekAccumulators, weekStart(date), 0, 0);
      this.add(monthAccumulators, date.slice(0, 7), 0, 0);
    }

    for (const staffId of staffIds) {
      const byDate: Record<string, OccupancyStaffDay> = {};
      const workByDate = working.get(staffId);
      const bookingsByDate = bookedByStaffDate.get(staffId);
      for (const date of dates) {
        const workingIntervals = mergeIntervals(workByDate?.get(date) ?? []);
        const bookedIntervals = mergeIntervals(bookingsByDate?.get(date) ?? []);
        const busyIntervals = intersectSets(workingIntervals, bookedIntervals);
        const freeIntervals = subtractSets(workingIntervals, busyIntervals);
        const workingMinutes = totalMinutes(workingIntervals);
        const bookedMinutes = totalMinutes(busyIntervals);
        const bookingAmount = bookingAmountsByStaffDate
          .get(staffId)
          ?.get(date);
        const bookingIds = bookingAmount?.ids ?? new Set<string>();
        const servicesTotal = bookingAmount?.amount ?? 0;
        const metric = this.metric(workingMinutes, bookedMinutes);
        const staffDay: OccupancyStaffDay = {
          ...metric,
          bookingCount: bookingIds.size,
          servicesTotal,
          workingIntervals,
          busyIntervals,
          freeIntervals,
        };
        byDate[date] = staffDay;

        this.add(dayAccumulators, date, workingMinutes, bookedMinutes);
        this.add(weekAccumulators, weekStart(date), workingMinutes, bookedMinutes);
        this.add(monthAccumulators, date.slice(0, 7), workingMinutes, bookedMinutes);
        this.add(staffAccumulators, staffId, workingMinutes, bookedMinutes);
        this.addStaffWeek(
          staffWeekAccumulators,
          staffId,
          weekStart(date),
          workingMinutes,
          bookedMinutes,
        );
        this.addHourBuckets(
          hourAccumulators,
          hourOfWeekAccumulators,
          date,
          workingIntervals,
          busyIntervals,
        );
      }
      staffDays[staffId] = byDate;
    }

    const byDay: Record<string, OccupancyDayMetrics> = {};
    for (const date of dates) {
      const metric = this.toMetric(dayAccumulators.get(date));
      const totals = bookingAmountsByDate.get(date);
      byDay[date] = {
        ...metric,
        bookingCount: totals?.ids.size ?? 0,
        servicesTotal: totals?.amount ?? 0,
      };
    }

    return {
      summary: this.toMetric(this.sum(dayAccumulators.values())),
      byDay,
      byWeek: this.toRecord(weekAccumulators),
      byMonth: this.toRecord(monthAccumulators),
      byHour: this.toRecord(hourAccumulators),
      byHourOfWeek: this.toRecord(hourOfWeekAccumulators),
      byStaff: this.toRecord(staffAccumulators),
      byStaffWeek: this.staffWeekRecord(staffWeekAccumulators),
      staffDays,
    };
  }

  private indexBookings(
    bookings: readonly BookingLoadInterval[],
    requestedDates: ReadonlySet<string>,
    bounds: DayBounds,
  ): Map<string, Map<string, Interval[]>> {
    const index = new Map<string, Map<string, Interval[]>>();
    for (const booking of bookings) {
      const byDate = index.get(booking.staffId) ?? new Map<string, Interval[]>();
      for (const piece of bounds.pieces(
        booking.startAt,
        booking.endAt,
        requestedDates,
      )) {
        const intervals = byDate.get(piece.date) ?? [];
        intervals.push(piece.interval);
        byDate.set(piece.date, intervals);
      }
      index.set(booking.staffId, byDate);
    }
    return index;
  }

  private indexBookingAmounts(
    bookings: readonly BookingLoadInterval[],
    dates: string[],
    timezone: string,
  ): Map<string, { ids: Set<string>; amount: number }> {
    const amounts = new Map<string, { ids: Set<string>; amount: number }>();
    const requestedDates = new Set(dates);
    for (const booking of bookings) {
      const date = TimeUtils.zonedDateStr(booking.startAt, timezone);
      if (!requestedDates.has(date)) continue;
      const totals = amounts.get(date) ?? { ids: new Set<string>(), amount: 0 };
      totals.ids.add(booking.bookingId);
      totals.amount += Number(booking.serviceAmount.toString());
      amounts.set(date, totals);
    }
    return amounts;
  }

  private indexBookingAmountsByStaff(
    bookings: readonly BookingLoadInterval[],
    dates: string[],
    timezone: string,
  ): Map<string, Map<string, { ids: Set<string>; amount: number }>> {
    const amounts = new Map<
      string,
      Map<string, { ids: Set<string>; amount: number }>
    >();
    const requestedDates = new Set(dates);
    for (const booking of bookings) {
      const date = TimeUtils.zonedDateStr(booking.startAt, timezone);
      if (!requestedDates.has(date)) continue;
      const byDate = amounts.get(booking.staffId) ?? new Map();
      const totals = byDate.get(date) ?? { ids: new Set<string>(), amount: 0 };
      totals.ids.add(booking.bookingId);
      totals.amount += Number(booking.serviceAmount.toString());
      byDate.set(date, totals);
      amounts.set(booking.staffId, byDate);
    }
    return amounts;
  }

  private addHourBuckets(
    byHour: Map<string, MetricAccumulator>,
    byHourOfWeek: Map<string, MetricAccumulator>,
    date: string,
    working: Interval[],
    busy: Interval[],
  ): void {
    const [year, month, day] = date.split('-').map(Number);
    const weekday = TimeUtils.isoWeekday(year, month, day);
    this.addIntervalsToHours(
      byHour,
      byHourOfWeek,
      date,
      weekday,
      working,
      'capacityMinutes',
    );
    this.addIntervalsToHours(
      byHour,
      byHourOfWeek,
      date,
      weekday,
      busy,
      'bookedMinutes',
    );
  }

  private addIntervalsToHours(
    byHour: Map<string, MetricAccumulator>,
    byHourOfWeek: Map<string, MetricAccumulator>,
    date: string,
    weekday: number,
    intervals: Interval[],
    field: 'capacityMinutes' | 'bookedMinutes',
  ): void {
    for (const interval of intervals) {
      let minute = interval.start;
      while (minute < interval.end) {
        const hour = Math.floor(minute / 60);
        const end = Math.min(interval.end, (hour + 1) * 60);
        const hourMetric = byHour.get(`${date}-${hour}`) ?? {
          capacityMinutes: 0,
          bookedMinutes: 0,
        };
        hourMetric[field] += end - minute;
        byHour.set(`${date}-${hour}`, hourMetric);
        const weekMetric = byHourOfWeek.get(`${weekday}-${hour}`);
        if (weekMetric) weekMetric[field] += end - minute;
        minute = end;
      }
    }
  }

  private emptyHoursOfWeek(): Map<string, MetricAccumulator> {
    const result = new Map<string, MetricAccumulator>();
    for (let weekday = 1; weekday <= 7; weekday++) {
      for (let hour = 0; hour < 24; hour++) {
        result.set(`${weekday}-${hour}`, { capacityMinutes: 0, bookedMinutes: 0 });
      }
    }
    return result;
  }

  private addStaffWeek(
    accumulators: Map<string, Map<string, MetricAccumulator>>,
    staffId: string,
    week: string,
    capacityMinutes: number,
    bookedMinutes: number,
  ): void {
    const weeks = accumulators.get(staffId) ?? new Map<string, MetricAccumulator>();
    this.add(weeks, week, capacityMinutes, bookedMinutes);
    accumulators.set(staffId, weeks);
  }

  private add(
    accumulators: Map<string, MetricAccumulator>,
    key: string,
    capacityMinutes: number,
    bookedMinutes: number,
  ): void {
    const current = accumulators.get(key) ?? {
      capacityMinutes: 0,
      bookedMinutes: 0,
    };
    current.capacityMinutes += capacityMinutes;
    current.bookedMinutes += bookedMinutes;
    accumulators.set(key, current);
  }

  private sum(values: Iterable<MetricAccumulator>): MetricAccumulator {
    const total = { capacityMinutes: 0, bookedMinutes: 0 };
    for (const value of values) {
      total.capacityMinutes += value.capacityMinutes;
      total.bookedMinutes += value.bookedMinutes;
    }
    return total;
  }

  private toMetric(value?: MetricAccumulator): OccupancyMetrics {
    const capacityMinutes = value?.capacityMinutes ?? 0;
    const bookedMinutes = value?.bookedMinutes ?? 0;
    return {
      capacityMinutes,
      bookedMinutes,
      pct: capacityMinutes ? (bookedMinutes / capacityMinutes) * 100 : 0,
      closed: capacityMinutes === 0,
    };
  }

  private toRecord(
    values: Map<string, MetricAccumulator>,
  ): Record<string, OccupancyMetrics> {
    return Object.fromEntries(
      [...values].map(([key, value]) => [key, this.toMetric(value)]),
    );
  }

  private staffWeekRecord(
    values: Map<string, Map<string, MetricAccumulator>>,
  ): Record<string, Record<string, OccupancyMetrics>> {
    return Object.fromEntries(
      [...values].map(([staffId, weeks]) => [staffId, this.toRecord(weeks)]),
    );
  }

  private metric(capacityMinutes: number, bookedMinutes: number): OccupancyMetrics {
    return this.toMetric({ capacityMinutes, bookedMinutes });
  }
}

function weekStart(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return TimeUtils.addDaysStr(
    date,
    1 - TimeUtils.isoWeekday(year, month, day),
  );
}

function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals]
    .filter((interval) => interval.start < interval.end)
    .sort((left, right) => left.start - right.start);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const previous = merged.at(-1);
    if (!previous || interval.start > previous.end) {
      merged.push({ ...interval });
    } else {
      previous.end = Math.max(previous.end, interval.end);
    }
  }
  return merged;
}

function intersectSets(left: Interval[], right: Interval[]): Interval[] {
  const intersections: Interval[] = [];
  for (const a of left) {
    for (const b of right) {
      const start = Math.max(a.start, b.start);
      const end = Math.min(a.end, b.end);
      if (start < end) intersections.push({ start, end });
    }
  }
  return mergeIntervals(intersections);
}

function subtractSets(working: Interval[], busy: Interval[]): Interval[] {
  const free: Interval[] = [];
  for (const shift of working) {
    let cursor = shift.start;
    for (const interval of busy) {
      if (interval.end <= cursor || interval.start >= shift.end) continue;
      if (interval.start > cursor) free.push({ start: cursor, end: interval.start });
      cursor = Math.max(cursor, interval.end);
      if (cursor >= shift.end) break;
    }
    if (cursor < shift.end) free.push({ start: cursor, end: shift.end });
  }
  return free;
}

function totalMinutes(intervals: Interval[]): number {
  return intervals.reduce((total, interval) => total + interval.end - interval.start, 0);
}
