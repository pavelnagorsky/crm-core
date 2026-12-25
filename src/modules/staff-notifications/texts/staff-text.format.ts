import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  calendarDayText,
  dayText,
  timeText,
  weekdayDayText,
} from '../../../shared/time/date-text.js';
import { capitalizeTerm } from '../../location/terms/rules/location-terms.rules.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';

type Clock = Pick<StaffNotificationTextContext, 'timezone' | 'now'>;

interface VisitTime {
  startAt: string;
  endAt: string;
}

interface VisitPerformers {
  staffName: string | null;
  resourceName: string | null;
}

/** A text with only what the notification has: the rest is empty. */
export function cardText(
  parts: Pick<TelegramCardText, 'tone' | 'title'> & Partial<TelegramCardText>,
): TelegramCardText {
  return {
    subject: null,
    when: null,
    changes: [],
    lines: [],
    quote: null,
    place: null,
    ...parts,
  };
}

/** «Завтра, 4 декабря · 10:00-11:30»; a day that is not near: «Суббота, 5 декабря · …». */
export function visitWhen(visit: VisitTime, { timezone, now }: Clock): string {
  const start = new Date(visit.startAt);
  const time = `${timeText(start, timezone)}-${timeText(new Date(visit.endAt), timezone)}`;
  return `${nearDay(TimeUtils.zonedDateStr(start, timezone), { timezone, now })} · ${time}`;
}

/** «Маникюр, мастер Ольга» and a line of the places: «Стол: Пул 3». */
export function visitLines(
  visit: VisitPerformers & { serviceTitle: string | null },
  { terms }: StaffNotificationTextContext,
): string[] {
  const service = [visit.serviceTitle, people(visit.staffName, terms.person)]
    .filter(Boolean)
    .join(', ');
  const place =
    visit.resourceName &&
    `${capitalizeTerm(terms.resource.nom)}: ${visit.resourceName}`;
  return [service && capitalizeTerm(service), place].filter(
    (line): line is string => !!line,
  );
}

/** Rows of who and where, for a move: «Мастер: Ольга», «Стол: Пул 3». */
export function performerRows(
  visit: VisitPerformers,
  { terms }: StaffNotificationTextContext,
): TelegramCardText['changes'] {
  return [
    { term: terms.person, value: visit.staffName },
    { term: terms.resource, value: visit.resourceName },
  ].flatMap(({ term, value }) =>
    value
      ? [
          {
            label: capitalizeTerm(
              value.includes(', ') ? term.plural : term.nom,
            ),
            value,
          },
        ]
      : [],
  );
}

/** «4 декабря» of an instant. */
export function instantDay(iso: string, { timezone, now }: Clock): string {
  return dayText(new Date(iso), timezone, now);
}

/** «4 декабря» of a calendar day `YYYY-MM-DD`. */
export function calendarDay(day: string, { timezone, now }: Clock): string {
  return calendarDayText(day, timezone, now);
}

/** Names that fit, then how many are left out: «Анна К., Олег П. и ещё 1». */
export function withMore(shown: string[], total: number): string {
  const more = total - shown.length;
  const list = shown.join(', ');
  return more > 0 ? `${list} и ещё ${more}` : list;
}

function people(
  names: string | null,
  term: StaffNotificationTextContext['terms']['person'],
): string | null {
  if (!names) return null;
  return `${names.includes(', ') ? term.plural : term.nom} ${names}`;
}

function nearDay(day: string, { timezone, now }: Clock): string {
  const today = TimeUtils.zonedDateStr(now, timezone);
  const label = calendarDayText(day, timezone, now);
  if (day === today) return `Сегодня, ${label}`;
  if (day === TimeUtils.addDaysStr(today, 1)) return `Завтра, ${label}`;
  return capitalizeTerm(weekdayDayText(day, timezone, now));
}
