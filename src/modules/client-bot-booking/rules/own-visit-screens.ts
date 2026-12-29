import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { shortTail } from '../../../shared/phone/phone-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { ClientChangeWay } from '../../bookings/enums/client-change-way.enum.js';
import { servicesTotal } from '../../bookings/rules/booking-services-total.rules.js';
import { clientVisitEnd } from '../../bookings/rules/client-visit-time.rules.js';
import { withHourly } from '../../bookings/utils/booking-item-hourly.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pressButton,
  urlButton,
} from '../../client-bot/rules/client-screen.js';
import {
  bookingCard,
  visitMoment,
} from '../../client-notifications/telegram/rules/booking-card.js';
import {
  askButton,
  visitButtons,
} from '../../client-notifications/telegram/rules/visit-buttons.js';
import { SHOWN_VISITS } from '../constants/client-bot-booking.constants.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { FreeDay } from '../interfaces/free-day.interface.js';
import { MoveTarget } from '../interfaces/move-target.interface.js';
import { OwnVisit } from '../interfaces/own-visit.interface.js';
import { choice } from './choice.js';
import { withShownNames } from './performer-words.js';
import { dayTitle, moneyText, placeText } from './screen-text.js';
import { dayChoices, timeChoices } from './time-choices.js';

const STATUSES: Partial<Record<string, string>> = {
  [BookingStatus.PENDING]: 'Ждёт подтверждения салона',
  [BookingStatus.CONFIRMED]: 'Подтверждена',
  [BookingStatus.COMPLETED]: 'Визит состоялся',
  [BookingStatus.CANCELLED]: 'Отменена',
};

const ADMIN = [pressButton('Администратор', { do: 'admin' })];

/** One message of «Мои записи». */
export function ownVisitScreen(visit: OwnVisit, now: Date): ClientScreen {
  const { booking, place, changeWay } = visit;
  return clientScreen({
    ...cardOf(visit, now),
    notes: [
      [STATUSES[booking.status], placeText(place)].filter(Boolean).join(' · '),
      ...(changeWay === ClientChangeWay.ASK && place.phone
        ? [place.phone]
        : []),
    ],
    buttons: visitButtons(booking.id, visit),
  });
}

/** The change was not made: somebody has changed the booking first. */
export function changedMeanwhileScreen(
  visit: OwnVisit,
  now: Date,
): ClientScreen {
  return { ...ownVisitScreen(visit, now), title: 'Запись уже изменилась' };
}

export function noVisitsScreen(phone: string): ClientScreen {
  return clientScreen({
    lines: [
      `По номеру ${shortTail(phone)} записей нет. Возможно, салон записал вас на другой номер. Напишите администратору, он проверит.`,
    ],
    buttons: [[pressButton('Записаться', { do: 'book' })], ADMIN],
  });
}

/** Under a list that does not show every visit. */
export function moreVisitsScreen(): ClientScreen {
  return clientScreen({
    lines: [
      `Это ближайшие записи, ${SHOWN_VISITS} из всех. Об остальных напишите администратору.`,
    ],
    buttons: [ADMIN],
  });
}

/** After the list: what the bot itself does not show. */
export function guestPageScreen(url: string): ClientScreen {
  return clientScreen({
    lines: ['Бонусы, абонементы и прошлые визиты - на вашей странице.'],
    buttons: [[urlButton('Бонусы и абонементы', url)]],
  });
}

/**
 * `pageUrl`: «Мои записи и бонусы» on the site, opened by a code from an SMS. `hasShown`: visits opened by links are
 * above already.
 */
export function phoneForVisitsScreen(
  pageUrl: string | null,
  hasShown: boolean,
): ClientScreen {
  return clientScreen({
    lines: [
      `Поделитесь номером, и я покажу ${hasShown ? 'все ваши' : 'ваши'} записи.`,
      ...(pageUrl
        ? [
            [
              { text: 'Или откройте их ' },
              { text: 'на сайте', url: pageUrl },
              { text: ' по коду из SMS.' },
            ],
          ]
        : []),
    ],
    keyboard: 'phone',
  });
}

export function refusedChangeScreen(
  refusal: ChangeRefusal,
  action: 'move' | 'cancel',
  { booking, place }: Pick<OwnVisit, 'booking' | 'place'>,
  noticeMinutes: number,
): ClientScreen {
  const isMove = action === 'move';
  const ask = {
    notes: place.phone ? [place.phone] : [],
    buttons: [[askButton(action, booking.id)]],
  };
  switch (refusal) {
    case ChangeRefusal.OVER:
      return clientScreen({
        lines: [
          `Эту запись уже нельзя ${isMove ? 'перенести' : 'отменить'}: она прошла или отменена.`,
        ],
        buttons: [[pressButton('Мои записи', { do: 'bookings' })]],
      });
    case ChangeRefusal.SALON_ONLY:
      return clientScreen({
        title: isMove
          ? 'Эту запись меняет только салон'
          : 'Эту запись отменяет только салон',
        lines: ['Могу передать вашу просьбу администратору.'],
        ...ask,
      });
    case ChangeRefusal.LATE:
      return clientScreen({
        title: isMove
          ? 'Перенести здесь уже нельзя'
          : 'Отменить здесь уже нельзя',
        lines: [
          `До визита меньше ${noticeText(noticeMinutes)}. Могу передать вашу просьбу администратору.`,
        ],
        ...ask,
      });
  }
}

/** Free times to move to. */
export function moveTimesAnswer(
  visit: OwnVisit,
  found: { day: FreeDay; wish: FreeTimeWish } | null,
  now: Date,
  title?: string,
): Pick<ClientBotAnswer, 'screen' | 'choices'> {
  const { booking, place } = visit;
  const bookingId = booking.id;
  const { lines } = cardOf(visit, now);
  if (!found)
    return {
      screen: clientScreen({
        lines: [
          ...lines,
          'Свободного времени для переноса пока нет. Напишите администратору, он подскажет.',
        ],
        buttons: [ADMIN],
      }),
    };
  const { day, wish } = found;
  const today = TimeUtils.zonedDateStr(now, place.timezone);
  const dayText = dayTitle(day.date, place.timezone, now);
  return {
    screen: clientScreen({
      title: title ?? dayText,
      lines: [...(title ? [dayText] : []), ...lines],
    }),
    choices: [
      ...timeChoices(day, wish, place.currency, false, (label, time) =>
        choice(label, {
          do: 'moveTo',
          bookingId,
          to: {
            startAt: `${day.date}T${time.time}:00`,
            sessionId: time.session?.id ?? null,
            total: time.price,
          },
        }),
      ),
      ...dayChoices(day, wish, place.timezone, now, (label, next) =>
        choice(label, { do: 'moveDay', bookingId, ...next }),
      ),
      // The days before were not read, but may be free.
      ...(!day.others.earlier && day.date > today
        ? [
            choice('Ближайшие дни', {
              do: 'moveDay',
              bookingId,
              from: today,
            }),
          ]
        : []),
    ],
  };
}

/** «Перенести запись?» */
export function moveQuestion(
  visit: OwnVisit,
  to: MoveTarget,
  waitsAgain: boolean,
  now: Date,
  isPriceNew: boolean,
): Pick<ClientBotAnswer, 'screen' | 'choices'> {
  const { booking, place } = visit;
  const { timezone, currency } = place;
  const bookingId = booking.id;
  const was = servicesTotal(booking.items).toFixed(2);
  const isSame = was === to.total;
  return {
    screen: clientScreen({
      title: isPriceNew ? 'Цена изменилась' : 'Перенести запись?',
      lines: [
        `Было: ${visitMoment(booking.startAt, timezone, now)}`,
        `Станет: ${visitMoment(TimeUtils.localToUtc(to.startAt, timezone), timezone, now)}`,
        isSame
          ? moneyText(to.total, currency)
          : `Цена: было ${moneyText(was, currency)}, станет ${moneyText(to.total, currency)}`,
      ],
      notes: waitsAgain
        ? ['После переноса запись снова ждёт подтверждения салона.']
        : [],
      buttons: [
        [pressButton('Оставить как есть', { do: 'keep', id: bookingId })],
      ],
    }),
    choices: [
      choice(
        `Перенести на ${to.startAt.slice(11, 16)}`,
        { do: 'moveYes', bookingId, to },
        'success',
      ),
      choice('Другое время', {
        do: 'moveDay',
        bookingId,
        from: to.startAt.slice(0, 10),
      }),
    ],
  };
}

/** «Отменить запись?» */
export function cancelQuestion(visit: OwnVisit, now: Date): ClientScreen {
  const { booking } = visit;
  const { when, lines } = cardOf(visit, now);
  return clientScreen({
    title: 'Отменить запись?',
    when,
    lines,
    buttons: [
      [
        pressButton(
          'Отменить запись',
          { do: 'cancelYes', id: booking.id },
          'danger',
        ),
      ],
      [pressButton('Оставить запись', { do: 'keep', id: booking.id })],
    ],
  });
}

export function failedChangeScreen(): ClientScreen {
  return clientScreen({
    lines: [
      'Не получилось изменить запись. Попробуйте ещё раз или напишите администратору.',
    ],
    buttons: [[pressButton('Мои записи', { do: 'bookings' })], ADMIN],
  });
}

function cardOf({ booking, place }: OwnVisit, now: Date) {
  return bookingCard(
    {
      startAt: booking.startAt,
      endAt: clientVisitEnd(booking),
      timezone: place.timezone,
      terms: place.terms,
      items: withShownNames(place, booking.items.map(withHourly)),
    },
    now,
  );
}

/** «3 часов», «1 часа», «30 минут», «1 дня»: after «меньше». */
function noticeText(minutes: number): string {
  const [count, one, many] =
    minutes >= 48 * 60 && minutes % (24 * 60) === 0
      ? [minutes / (24 * 60), 'дня', 'дней']
      : minutes >= 60 && minutes % 60 === 0
        ? [minutes / 60, 'часа', 'часов']
        : [minutes, 'минуты', 'минут'];
  return `${count} ${russianPlural(count as number, one as string, many as string, many as string)}`;
}
