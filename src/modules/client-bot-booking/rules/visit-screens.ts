import { StaffKind } from '@prisma/client';
import { phoneTail } from '../../../shared/phone/phone-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientBotChoice } from '../../client-bot/interfaces/client-bot-choice.interface.js';
import { ClientButton } from '../../client-bot/interfaces/client-button.type.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pageButton,
  pressButton,
} from '../../client-bot/rules/client-screen.js';
import { bookingCard } from '../../client-notifications/telegram/rules/booking-card.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { FreeDay } from '../interfaces/free-day.interface.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { VisitCard } from '../interfaces/visit-card.interface.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';
import { choice } from './choice.js';
import { busyText, otherText } from './performer-words.js';
import { dayTitle, moneyText, timeLabel } from './screen-text.js';

const PAGE = 'Записаться на странице';

export function pageButtons(
  place: Pick<BotPlace, 'pageUrl'> | null,
  label = PAGE,
): ClientButton[][] {
  return place?.pageUrl ? [[pageButton(label, place.pageUrl)]] : [];
}

/** Free times of one day, a button for each. */
export function timesAnswer(
  {
    place,
    request,
    day,
    services,
    lead,
    title,
    performer,
  }: {
    place: BotPlace;
    /** Who does the services. */
    performer: StaffKind;
    request: VisitRequest;
    day: FreeDay;
    /** «Маникюр с покрытием, 1 ч 30 мин.» */
    services: string;
    /** «Свободно после 17:00:» */
    lead: string;
    /** Missing: the day. */
    title?: string;
  },
  now: Date,
): Pick<ClientBotAnswer, 'screen' | 'choices'> {
  const locationId = place.id;
  const dayText = dayTitle(day.date, place.timezone, now);
  return {
    screen: clientScreen({
      title: title ?? dayText,
      lines: title ? [dayText, services, lead] : [services, lead],
    }),
    choices: [
      ...day.times.map((time) =>
        choice(timeLabel(time, place.currency, !request.staffId), {
          do: 'visit',
          locationId,
          request: {
            ...request,
            preferredStaffIds: time.session ? [] : time.staffIds,
            sessionId: time.session?.id ?? null,
            startAt: `${day.date}T${time.time}:00`,
          },
        }),
      ),
      choice('Другой день', {
        do: 'times',
        locationId,
        request,
        wish: { from: TimeUtils.addDaysStr(day.date, 1) },
      }),
      ...otherPerformer(place, request, performer, { from: day.date }),
    ],
  };
}

/** «Другой мастер»: only to one who has asked for somebody. */
function otherPerformer(
  place: BotPlace,
  request: VisitRequest,
  performer: StaffKind,
  wish: FreeTimeWish,
): ClientBotChoice[] {
  if (!request.staffId) return [];
  return [
    choice(otherText(place, performer), {
      do: 'times',
      locationId: place.id,
      request: { ...request, staffId: null },
      wish,
    }),
  ];
}

/** Nothing is free in the whole booking window. */
export function noTimesAnswer({
  place,
  request,
  services,
  title,
  performer,
}: {
  place: BotPlace;
  request: VisitRequest;
  services: string;
  title?: string;
  performer: StaffKind;
}): Pick<ClientBotAnswer, 'screen' | 'choices'> {
  return {
    screen: clientScreen({
      title: title ?? null,
      lines: [
        services,
        request.staffId
          ? busyText(place, performer)
          : 'Свободного времени пока нет. Напишите администратору, он подскажет.',
      ],
      buttons: [
        ...pageButtons(place),
        [pressButton('Администратор', { do: 'admin' })],
      ],
    }),
    choices: otherPerformer(place, request, performer, {}),
  };
}

export function sharePhoneScreen(): ClientScreen {
  return clientScreen({
    lines: ['Поделитесь номером, чтобы записаться. Он нужен салону для связи.'],
    keyboard: 'phone',
  });
}

/** «Проверьте запись». */
export function visitCardScreen(card: VisitCard, now: Date): ClientScreen {
  const money = (amount: string) => moneyText(amount, card.currency);
  const { when, lines, notes } = bookingCard({ ...card, price: null }, now);
  const id = card.draftId;
  const isPriceNew = card.oldTotal !== null && card.oldTotal !== card.total;
  return clientScreen({
    title: isPriceNew
      ? 'Цена изменилась'
      : card.oldTotal !== null
        ? 'Проверьте запись ещё раз'
        : 'Проверьте запись',
    when,
    lines: [
      ...lines,
      ...(card.abonement
        ? [
            `По абонементу «${card.abonement.name}»: останется ${card.abonement.left}`,
            `К оплате ${money(card.total)}`,
          ]
        : [
            isPriceNew
              ? `Было ${money(card.oldTotal!)}, сейчас ${money(card.total)}.`
              : card.listTotal
                ? `${money(card.total)} вместо ${money(card.listTotal)}`
                : money(card.total),
          ]),
      ...(card.promoCode ? [`Промокод ${card.promoCode} применён`] : []),
      ...(card.refusedPromoCode
        ? [`Промокод ${card.refusedPromoCode} не подошёл`]
        : []),
      ...(card.withCertificate ? ['Сертификат спишем при оплате'] : []),
      ...(card.forWhom ? [`Для кого: ${card.forWhom}`] : []),
    ],
    notes: [
      ...notes,
      card.forWhom
        ? `Запись будет на ваш номер: ${card.name}, ${phoneTail(card.phone)}`
        : `${card.name}, ${phoneTail(card.phone)}`,
    ],
    buttons: [
      [
        pressButton(
          isPriceNew ? `Записаться за ${money(card.total)}` : 'Записаться',
          { do: 'confirm', id },
          'success',
        ),
      ],
      [pressButton('Другое время', { do: 'otherTime', id })],
      ...(card.abonement && card.canSkipAbonement
        ? [[pressButton('Без абонемента', { do: 'noAbonement', id })]]
        : []),
      ...(card.isNew
        ? [[pressButton('Изменить имя', { do: 'rename', id })]]
        : []),
      ...(card.forWhom
        ? []
        : [
            [
              pressButton('Записать другого человека', {
                do: 'otherPerson',
                id,
              }),
            ],
          ]),
    ],
  });
}

/** The salon tries its bot. */
export function testDoneScreen(status: 'BOOKED' | 'CHANGED'): ClientScreen {
  return clientScreen({
    tone: 'check',
    title:
      status === 'BOOKED'
        ? 'Это проверка, запись не создана'
        : 'Это проверка, запись не изменена',
    lines:
      status === 'BOOKED' ? ['Клиент увидел бы здесь: «Вы записаны».'] : [],
  });
}
