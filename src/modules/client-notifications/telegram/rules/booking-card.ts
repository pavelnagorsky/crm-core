import { StaffKind } from '@prisma/client';
import { differenceInDays } from 'date-fns';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import {
  calendarDayText,
  timeText,
  weekdayDayText,
} from '../../../../shared/time/date-text.js';
import { groupTextLines } from '../../../bookings/rules/booking-lines-text.rules.js';
import type { ClientScreen } from '../../../client-bot/interfaces/client-screen.interface.js';
import { TermForms } from '../../../location/terms/interfaces/term-forms.interface.js';
import { performerNames } from '../../../staff/rules/performer-lines.rules.js';
import { BookingCardFacts } from '../interfaces/booking-card-facts.interface.js';

const CLEAR_DAYS = 300;

/**
 * A visit as every message of the bot shows it: when, services with masters, then the price and the contacts the caller
 * gives. An empty fact takes no line.
 */
export function bookingCard(
  facts: BookingCardFacts,
  now: Date,
): Pick<ClientScreen, 'when' | 'lines' | 'notes'> {
  return {
    when: visitWhen(facts.startAt, facts.endAt, facts.timezone, now),
    lines: [
      ...serviceLines(facts),
      facts.byAbonement ? 'По абонементу' : null,
      facts.price,
    ].filter(isText),
    notes: [facts.address, facts.phone].filter(isText),
  };
}

/** «Суббота, 2 января · 18:30-20:00», «Завтра, 31 декабря · 18:30-20:00». */
export function visitWhen(
  startAt: Date,
  endAt: Date,
  timezone: string,
  now: Date,
): string {
  const day = TimeUtils.zonedDateStr(startAt, timezone);
  const year = yearAround(startAt, now);
  const near = ['Сегодня', 'Завтра'][daysUntil(startAt, timezone, now)];
  const date = near
    ? `${near}, ${calendarDayText(day, timezone, year)}`
    : capitalize(weekdayDayText(day, timezone, year));
  return `${date} · ${timeText(startAt, timezone)}-${timeText(endAt, timezone)}`;
}

/** «суббота, 2 января, 18:30». */
export function visitMoment(at: Date, timezone: string, now: Date): string {
  const day = TimeUtils.zonedDateStr(at, timezone);
  return `${weekdayDayText(day, timezone, yearAround(at, now))}, ${timeText(at, timezone)}`;
}

/** The year is named only when the day could be mistaken for another one: «2 января» seen in December is clear. */
export function yearAround(at: Date, now: Date): Date {
  return Math.abs(differenceInDays(at, now)) < CLEAR_DAYS ? at : now;
}

/** Calendar days of the location between now and the visit. */
export function daysUntil(at: Date, timezone: string, now: Date): number {
  const day = (date: Date) =>
    TimeUtils.dateOnly(TimeUtils.zonedDateStr(date, timezone)).getTime();
  return Math.round((day(at) - day(now)) / (24 * 60 * 60_000));
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** «Маникюр с покрытием, мастер Ольга»; a place goes by its own name: «Пул · 2 ч, Стол 3». */
function serviceLines({ items, terms }: BookingCardFacts): string[] {
  return groupTextLines(items, terms.resource).map((line) =>
    [
      line.text,
      people(performerNames(line.items, StaffKind.PERSON), terms.person),
      performerNames(line.items, StaffKind.RESOURCE).join(', '),
    ]
      .filter(isText)
      .join(', '),
  );
}

function people(names: string[], term: TermForms): string {
  if (!names.length) return '';
  return `${names.length > 1 ? term.plural : term.nom} ${names.join(', ')}`;
}

function isText(text: string | null | undefined): text is string {
  return Boolean(text?.trim());
}
