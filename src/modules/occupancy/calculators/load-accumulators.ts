import { TimeUtils } from '../../../shared/time/time.utils.js';
import { Interval } from '../../calendar/interfaces/calendar-types.interface.js';
import { LoadAmount } from '../interfaces/load-amount.interface.js';
import { OccupancyMetrics } from '../interfaces/occupancy-metrics.interface.js';

const HOUR_MINUTES = 60;

export function noLoad(): LoadAmount {
  return {
    capacityMinutes: 0,
    bookedMinutes: 0,
    sessionMinutes: 0,
    seats: 0,
    seatsTaken: 0,
  };
}

export function addLoad(total: LoadAmount, amount: LoadAmount): void {
  total.capacityMinutes += amount.capacityMinutes;
  total.bookedMinutes += amount.bookedMinutes;
  total.sessionMinutes += amount.sessionMinutes;
  total.seats += amount.seats;
  total.seatsTaken += amount.seatsTaken;
}

export function addLoadTo(
  totals: Map<string, LoadAmount>,
  key: string,
  amount: LoadAmount,
): void {
  const total = totals.get(key) ?? noLoad();
  addLoad(total, amount);
  totals.set(key, total);
}

/**
 * Free or booked time for visits is worth its minutes. A group session is worth its minutes too, booked by the
 * share of the seats taken; past the limit it is just full.
 */
export function sessionAmount(
  minutes: number,
  seats: number,
  seatsTaken: number,
): LoadAmount {
  const taken = Math.min(seatsTaken, seats);
  return {
    capacityMinutes: minutes,
    bookedMinutes: (minutes * taken) / seats,
    sessionMinutes: minutes,
    seats,
    seatsTaken: taken,
  };
}

/** Where only sessions make the capacity the load is in seats: 41 of 66 is 62%, however long each lasts. */
export function toMetrics(value: LoadAmount = noLoad()): OccupancyMetrics {
  const { capacityMinutes, bookedMinutes, sessionMinutes } = value;
  const share =
    capacityMinutes === 0
      ? 0
      : sessionMinutes === capacityMinutes
        ? value.seatsTaken / value.seats
        : bookedMinutes / capacityMinutes;
  return {
    capacityMinutes,
    bookedMinutes: Math.round(bookedMinutes),
    pct: share * 100,
    closed: capacityMinutes === 0,
  };
}

/** The load of one day by hour: «date-hour» and «weekday-hour» of the known weekday cells. */
export class HourLoads {
  readonly byHour = new Map<string, LoadAmount>();
  readonly byHourOfWeek = new Map<string, LoadAmount>();

  constructor() {
    for (let weekday = 1; weekday <= 7; weekday++)
      for (let hour = 0; hour < 24; hour++)
        this.byHourOfWeek.set(`${weekday}-${hour}`, noLoad());
  }

  /** `amountOf` tells what the given minutes of the interval add to an hour. */
  add(
    date: string,
    intervals: readonly Interval[],
    amountOf: (minutes: number) => LoadAmount,
  ): void {
    const [year, month, day] = date.split('-').map(Number);
    const weekday = TimeUtils.isoWeekday(year, month, day);
    for (const interval of intervals) {
      let minute = interval.start;
      while (minute < interval.end) {
        const hour = Math.floor(minute / HOUR_MINUTES);
        const end = Math.min(interval.end, (hour + 1) * HOUR_MINUTES);
        const amount = amountOf(end - minute);
        addLoadTo(this.byHour, `${date}-${hour}`, amount);
        addLoadTo(this.byHourOfWeek, `${weekday}-${hour}`, amount);
        minute = end;
      }
    }
  }
}
