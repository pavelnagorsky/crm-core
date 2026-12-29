import { BookingStatus, StaffKind } from '@prisma/client';
import { russianPlural } from '../../../../shared/i18n/russian-plural.js';
import type { ClientButton } from '../../../client-bot/interfaces/client-button.type.js';
import type { ClientScreen } from '../../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pressButton,
  urlButton,
} from '../../../client-bot/rules/client-screen.js';
import { performerNames } from '../../../staff/rules/performer-lines.rules.js';
import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';
import { VisitMessageKind } from '../interfaces/visit-message-kind.type.js';
import { VisitScreenFacts } from '../interfaces/visit-screen-facts.interface.js';
import {
  bookingCard,
  capitalize,
  daysUntil,
  visitMoment,
} from './booking-card.js';
import { visitButtons } from './visit-buttons.js';

const WAITS = 'Салон ещё подтвердит запись, и я сообщу.';

/** The words of a message about a visit. */
export function visitScreen(
  kind: VisitMessageKind,
  facts: VisitScreenFacts,
  now: Date,
): ClientScreen {
  const card = bookingCard(facts, now);
  const services = bookingCard({ ...facts, byAbonement: false }, now).lines;
  const moment = visitMoment(facts.startAt, facts.timezone, now);
  const waits = facts.status === BookingStatus.PENDING ? [WAITS] : [];
  const change = visitButtons(facts.bookingId, facts);
  /** Only the salon changes it now. */
  const call = facts.phone ? [facts.phone] : [];
  const map = facts.mapUrl ? [[urlButton('Как добраться', facts.mapUrl)]] : [];

  switch (kind) {
    case BookingMessageKind.BOOKED:
      return clientScreen({
        ...card,
        tone: 'good',
        title: 'Вы записаны',
        notes: [
          ...card.notes,
          ...(facts.remindsDayBefore ? ['Напомню за день.'] : []),
        ],
        buttons: [...change, ...map],
      });
    case BookingMessageKind.REQUESTED:
      return clientScreen({
        tone: 'wait',
        title: 'Заявка отправлена',
        when: card.when,
        lines: [...card.lines, 'Салон подтвердит её, и я сообщу.'],
        notes: call,
        buttons: change,
      });
    case BookingMessageKind.CONFIRMED:
      return clientScreen({
        tone: 'good',
        title: 'Салон подтвердил запись',
        when: card.when,
        lines: services,
        notes: call,
        buttons: [...change, ...map],
      });
    case BookingMessageKind.RESTORED:
      return clientScreen({
        tone: 'good',
        title: 'Запись снова в силе',
        when: card.when,
        lines: services,
        notes: call,
        buttons: [...change, ...map],
      });
    case BookingMessageKind.MOVED:
      return clientScreen({
        tone: 'good',
        title: 'Запись перенесена',
        when: card.when,
        lines: services,
        notes: call,
        buttons: change,
      });
    case BookingMessageKind.MOVE_REQUESTED:
      return clientScreen({
        tone: 'wait',
        title: 'Перенос отправлен',
        when: card.when,
        lines: ['Салон подтвердит новое время, и я сообщу.'],
        notes: call,
        buttons: change,
      });
    case BookingMessageKind.CANCELLED:
      return clientScreen({
        title: 'Запись отменена',
        lines: [capitalize(moment)],
        buttons: [[pressButton('Записаться снова', { do: 'book' })]],
      });
    case BookingMessageKind.LINKED:
      return clientScreen({
        tone: 'good',
        title: 'Буду напоминать здесь',
        when: card.when,
        lines: [...services, ...waits],
        notes: card.notes,
        buttons: [...change, ...map],
      });
    case BookingMessageKind.REMINDER:
      return clientScreen({
        tone: 'good',
        title: reminderTitle(facts, now),
        when: card.when,
        lines: [...services, ...waits],
        notes: card.notes,
        buttons: [...change, ...map],
      });
    case BookingMessageKind.STAFF_BOOKED:
      return clientScreen({
        ...card,
        tone: 'good',
        title: 'Салон записал вас',
        lines: [...card.lines, ...waits],
        buttons: [...change, ...map],
      });
    case BookingMessageKind.STAFF_MOVED:
      return clientScreen({
        tone: 'wait',
        title: 'Салон перенёс запись',
        lines: [
          ...(facts.previousStartAt
            ? [
                `Было: ${visitMoment(facts.previousStartAt, facts.timezone, now)}`,
              ]
            : []),
          `Стало: ${moment}`,
          ...services,
          ...waits,
        ],
        notes: call,
        buttons: change,
      });
    case BookingMessageKind.REQUEST_DECLINED:
      return clientScreen({
        tone: 'bad',
        title: 'Салон не смог принять заявку',
        lines: [`${capitalize(moment)}.`, ...services],
        buttons: insteadButtons(),
      });
    case BookingMessageKind.STAFF_CANCELLED:
      return clientScreen({
        tone: 'bad',
        title: 'Салон отменил запись',
        lines: [`${capitalize(moment)}.`, ...services],
        buttons: insteadButtons(),
      });
    case BookingMessageKind.SESSION_CANCELLED:
      return clientScreen({
        tone: 'bad',
        title: 'Салон отменил занятие',
        lines: [
          `${capitalize(moment)}.`,
          ...services,
          ...(facts.reason?.trim() ? [facts.reason.trim()] : []),
        ],
        buttons: insteadButtons(),
      });
    case BookingMessageKind.SESSION_STAFF_CHANGED:
      return clientScreen({
        tone: 'wait',
        title: leaderTitle(facts),
        when: card.when,
        lines: services,
        notes: call,
        buttons: change,
      });
    case BookingMessageKind.WAITLIST_ENROLLED:
      return clientScreen({
        ...card,
        tone: 'good',
        title: 'Место освободилось, вы записаны',
        lines: [...card.lines, ...waits],
        buttons: [...change, ...map],
      });
  }
}

export function insteadButtons(): ClientButton[][] {
  return [
    [pressButton('Выбрать другое время', { do: 'book' })],
    [pressButton('Администратор', { do: 'admin' })],
  ];
}

function reminderTitle(
  { startAt, timezone }: VisitScreenFacts,
  now: Date,
): string {
  const days = daysUntil(startAt, timezone, now);
  if (days <= 0) return 'Сегодня ждём вас';
  if (days === 1) return 'Завтра ждём вас';
  return `Через ${days} ${russianPlural(days, 'день', 'дня', 'дней')} ждём вас`;
}

function leaderTitle({ items }: VisitScreenFacts): string {
  const names = performerNames(items, StaffKind.PERSON);
  return names.length
    ? `Теперь занятие ${names.length > 1 ? 'ведут' : 'ведёт'} ${names.join(', ')}`
    : 'Занятие изменилось';
}
