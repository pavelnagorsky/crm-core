import { russianPlural } from '../../../../shared/i18n/russian-plural.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { DashboardRangeDto } from '../../../dashboard/dto/dashboard-range.dto.js';
import { DashboardPeriod } from '../../../dashboard/enums/dashboard-period.enum.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import {
  calendarDayText,
  periodText,
} from '../../../../shared/time/date-text.js';
import { ToolPeriod } from '../../enums/tool-period.enum.js';
import { ResolvedPeriod } from '../../interfaces/resolved-period.interface.js';
import { ReportRequest } from './interfaces/report-request.interface.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';

const DAY_MS = 86_400_000;

/** The period of the cabinet reports: the days of the tool period, both ends included. */
export function dashboardRange(period: ResolvedPeriod): DashboardRangeDto {
  return validateDto(DashboardRangeDto, {
    period: DashboardPeriod.CUSTOM,
    from: period.from,
    to: TimeUtils.addDaysStr(period.toExclusive, -1),
  });
}

/** «Неделя ещё не закончилась: считаем по сегодня.»; null for a finished period. */
export function unfinishedText(request: ReportRequest): string | null {
  const { period, word } = request;
  if (period.cut) {
    if (word === ToolPeriod.THIS_WEEK)
      return 'Неделя ещё не закончилась: считаем по сегодня.';
    if (word === ToolPeriod.THIS_MONTH)
      return 'Месяц ещё не закончился: считаем по сегодня.';
    return 'Будущие дни не считаем: период до сегодня.';
  }
  return period.unfinished ? 'Сегодняшний день ещё не закончился.' : null;
}

/**
 * The head of a report answer: the location and the days counted, an unfinished day or month, the first day with data
 * and the previous period it is compared with, or why there is none. `compared` false for a screen without comparison.
 */
export function rangeLines(
  range: ResolvedRange,
  request: ReportRequest,
  compared = true,
): string[] {
  const { location, period, ctx } = request;
  const tz = range.timezone;
  const day = (date: Date) => TimeUtils.zonedDateStr(date, tz);
  const words = (from: Date, to: Date) =>
    periodText(day(from), day(to), tz, ctx.now);
  const lines = [`${location.name}, ${words(range.from, range.to)}.`];
  const unfinished = unfinishedText(request);
  if (unfinished) lines.push(unfinished);
  const since = range.dataSince ? day(range.dataSince) : null;
  if (since && since > period.from)
    lines.push(
      `Данные в Klendo с ${calendarDayText(since, tz, ctx.now)}: считаем с этого дня.`,
    );
  if (!compared) return lines;
  if (range.compareWithPrevious) {
    const days = Math.round(
      (range.previousTo.getTime() - range.previousFrom.getTime()) / DAY_MS,
    );
    const previous =
      days === 1
        ? 'с предыдущим днём'
        : `с ${russianPlural(days, 'предыдущим', 'предыдущими', 'предыдущими')} ${days} ${russianPlural(days, 'днём', 'днями', 'днями')}`;
    lines.push(
      `Сравниваем ${previous}: ${words(range.previousFrom, range.previousTo)}.`,
    );
  } else if (since) {
    lines.push(
      `Сравнить не с чем: данные в Klendo с ${calendarDayText(since, tz, ctx.now)}.`,
    );
  } else {
    lines.push('Сравнить не с чем: в Klendo ещё нет записей и продаж.');
  }
  return lines;
}
