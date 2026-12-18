import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { CalendarDayParser } from '../compile/calendar-day.parser.js';
import { LineSegment } from '../interfaces/line-segment.interface.js';
import { LineSpan } from '../interfaces/line-span.interface.js';
import { VisitTime } from '../interfaces/visit-time.interface.js';

const MINUTES_PER_DAY = 1440;
const MS_PER_MINUTE = 60_000;

/**
 * Cuts an hourly line into segments (docs/resources-rental-tech.md, 5.2): at every local midnight and
 * every rule edge, so each rule covers a segment whole or not at all. `edges` are minutes of the day
 * (0 < edge < 1440), ascending.
 */
export class LineSegmentsCalculator {
  private constructor() {}

  /**
   * From UTC moments: local dates and minutes come from the location zone, minutes are real elapsed
   * time. A clock change inside the line also cuts it, so a segment never spans two offsets.
   */
  static fromSpan(
    span: LineSpan,
    timezone: string,
    edges: readonly number[],
  ): LineSegment[] {
    const { startMs, endMs } = span;
    if (
      !Number.isSafeInteger(startMs) ||
      !Number.isSafeInteger(endMs) ||
      startMs % MS_PER_MINUTE !== 0 ||
      endMs % MS_PER_MINUTE !== 0 ||
      endMs <= startMs
    )
      throw new RangeError(`Invalid line span ${startMs}-${endMs}`);
    const segments: LineSegment[] = [];
    let at = startMs;
    while (at < endMs) {
      const local = LineSegmentsCalculator.local(at, timezone);
      const next = LineSegmentsCalculator.nextEdge(local.minute, edges);
      let cut = at + (next - local.minute) * MS_PER_MINUTE;
      if (LineSegmentsCalculator.offset(cut, timezone) !== local.offset)
        cut = LineSegmentsCalculator.offsetChange(at, cut, local.offset, timezone);
      const end = Math.min(cut, endMs);
      segments.push({
        day: CalendarDayParser.parse(local.date),
        startMinute: local.minute,
        minutes: (end - at) / MS_PER_MINUTE,
      });
      at = end;
    }
    return segments;
  }

  /** From a local start as wall time, `minutes` long (a preview without a moment). */
  static fromLocal(
    start: VisitTime,
    minutes: number,
    edges: readonly number[],
  ): LineSegment[] {
    if (!Number.isSafeInteger(minutes) || minutes <= 0)
      throw new RangeError(`Invalid line length ${minutes}`);
    const segments: LineSegment[] = [];
    let date = start.date;
    let minute = start.minute;
    let rest = minutes;
    while (rest > 0) {
      const length = Math.min(
        LineSegmentsCalculator.nextEdge(minute, edges) - minute,
        rest,
      );
      segments.push({
        day: CalendarDayParser.parse(date),
        startMinute: minute,
        minutes: length,
      });
      rest -= length;
      minute += length;
      if (minute === MINUTES_PER_DAY) {
        date = TimeUtils.addDaysStr(date, 1);
        minute = 0;
      }
    }
    return segments;
  }

  private static nextEdge(minute: number, edges: readonly number[]): number {
    for (const edge of edges) if (edge > minute) return edge;
    return MINUTES_PER_DAY;
  }

  private static local(
    at: number,
    timezone: string,
  ): { date: string; minute: number; offset: number } {
    const parts = TimeUtils.toZonedParts(new Date(at), timezone);
    const wall = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    return {
      date: TimeUtils.zonedDateStr(new Date(at), timezone),
      minute: parts.hour * 60 + parts.minute,
      offset: wall - at,
    };
  }

  private static offset(at: number, timezone: string): number {
    return LineSegmentsCalculator.local(at, timezone).offset;
  }

  /** The first minute in (from, to] with another offset than `offset`. */
  private static offsetChange(
    from: number,
    to: number,
    offset: number,
    timezone: string,
  ): number {
    let low = from / MS_PER_MINUTE;
    let high = to / MS_PER_MINUTE;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (LineSegmentsCalculator.offset(middle * MS_PER_MINUTE, timezone) === offset)
        low = middle;
      else high = middle;
    }
    return high * MS_PER_MINUTE;
  }
}
