import { TimeUtils } from '../../../shared/time/time.utils.js';
import { DayPiece } from '../interfaces/day-piece.interface.js';

interface Day {
  date: string;
  start: Date;
  end: Date;
}

const MINUTE_MS = 60_000;
const DAY_MS = 1440 * MINUTE_MS;

/** UTC bounds of local days in one timezone, each computed once. */
export class DayBounds {
  private readonly bounds = new Map<string, { start: Date; end: Date }>();
  /** Days of a range in order, built once per range set: `pieces` searches them. */
  private readonly sorted = new WeakMap<ReadonlySet<string>, Day[]>();

  constructor(private readonly timezone: string) {}

  of(date: string): { start: Date; end: Date } {
    let day = this.bounds.get(date);
    if (!day) {
      day = {
        start: TimeUtils.localToUtc(`${date}T00:00:00`, this.timezone),
        end: TimeUtils.localToUtc(
          `${TimeUtils.addDaysStr(date, 1)}T00:00:00`,
          this.timezone,
        ),
      };
      this.bounds.set(date, day);
    }
    return day;
  }

  /**
   * The parts of [startAt, endAt) on each of `dates` it touches, in minutes from local
   * midnight: [start, 1440) on the first day, [0, end) on the last, the whole day between.
   * A loader expands thousands of visits, so the day is found by a binary search over the
   * bounds of the range, and on a day of 24 hours the minutes are plain arithmetic; only a
   * clock-change day asks the timezone.
   */
  pieces(startAt: Date, endAt: Date, dates: ReadonlySet<string>): DayPiece[] {
    const days = this.daysOf(dates);
    const pieces: DayPiece[] = [];
    const from = startAt.getTime();
    const to = endAt.getTime();
    for (
      let index = this.firstEndingAfter(days, from);
      index < days.length && days[index].start.getTime() < to;
      index++
    ) {
      const day = days[index];
      const dayStart = day.start.getTime();
      const dayEnd = day.end.getTime();
      if (from >= dayEnd || to <= dayStart) continue;
      pieces.push({
        date: day.date,
        interval: {
          start: from <= dayStart ? 0 : this.minutes(startAt, day),
          end: to >= dayEnd ? 1440 : this.minutes(endAt, day),
        },
      });
    }
    return pieces;
  }

  private daysOf(dates: ReadonlySet<string>): Day[] {
    let days = this.sorted.get(dates);
    if (!days) {
      days = [...dates].sort().map((date) => ({ date, ...this.of(date) }));
      this.sorted.set(dates, days);
    }
    return days;
  }

  /** Index of the first day that ends after `instant`. */
  private firstEndingAfter(days: Day[], instant: number): number {
    let low = 0;
    let high = days.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (days[middle].end.getTime() <= instant) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** Minutes from local midnight of an instant inside the day. */
  private minutes(instant: Date, day: Day): number {
    if (day.end.getTime() - day.start.getTime() === DAY_MS)
      return Math.floor((instant.getTime() - day.start.getTime()) / MINUTE_MS);
    return TimeUtils.dateToMinutes(instant, this.timezone);
  }
}
