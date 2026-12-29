import { StaffKind } from '@prisma/client';
import { ClientBotChoice } from '../../client-bot/interfaces/client-bot-choice.interface.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { clientScreen } from '../../client-bot/rules/client-screen.js';
import { capitalize } from '../../client-notifications/telegram/rules/booking-card.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';
import { choice } from './choice.js';
import { performerTerm } from './performer-words.js';
import { pageButtons } from './visit-screens.js';

const EXAMPLE_LENGTH = 40;

/** With the menu under the input field: Telegram takes either it or buttons, so the invitation is the next message. */
export function greetingScreen(
  salon: string,
  greeting: string | null,
): ClientScreen {
  return clientScreen({
    lines: [greeting ?? `Здравствуйте! Это ${salon}, я бот для записи.`],
    keyboard: 'menu',
  });
}

/** How to book here. */
export function inviteScreen({
  place,
  hasDialogs,
  service,
  performer,
  example,
}: {
  place: BotPlace;
  /** The AI answers this person. */
  hasDialogs: boolean;
  /** What the link was about. */
  service: string | null;
  performer: { name: string; kind: StaffKind } | null;
  /** A service to show how to write. */
  example: string | null;
}): ClientScreen {
  const about = [
    service && `${service}.`,
    performer &&
      `${capitalize(performerTerm(place, performer.kind).nom)}: ${performer.name}.`,
  ].filter(Boolean);
  if (!hasDialogs)
    return clientScreen({
      lines: [
        [...about, 'Чтобы записаться, выберите время на странице.'].join(' '),
      ],
      buttons: pageButtons(place, 'Записаться'),
    });
  const ask = service
    ? 'Напишите, когда вам удобно.'
    : performer
      ? 'Напишите, на какую услугу и когда вас записать.'
      : 'Напишите, на что и когда вас записать.';
  const sample =
    !service && example && example.length <= EXAMPLE_LENGTH
      ? ` Например: «${example.charAt(0).toLowerCase()}${example.slice(1)} в субботу после 17».`
      : '';
  return clientScreen({
    lines: [[...about, `${ask}${sample}`].join(' ')],
    buttons: pageButtons(place),
  });
}

/** Free times of the same services at once. */
export function repeatChoice(
  { id: locationId }: BotPlace,
  request: VisitRequest,
): ClientBotChoice {
  return choice('Повторить прошлую запись', {
    do: 'times',
    locationId,
    request,
    wish: {},
  });
}

export function phoneSavedScreen(): ClientScreen {
  return clientScreen({
    lines: ['Спасибо, номер сохранён.'],
    keyboard: 'menu',
  });
}

export function foreignPhoneScreen(): ClientScreen {
  return clientScreen({
    lines: ['Поделитесь своим номером кнопкой ниже.'],
    keyboard: 'phone',
  });
}

/** Without a page there is room for the menu: Telegram takes either it or buttons. */
export function badPhoneScreen(
  phone: string | null,
  place: BotPlace | null,
): ClientScreen {
  const buttons = pageButtons(place);
  const ways = [
    phone && `по телефону ${phone}`,
    buttons.length && 'на странице',
  ].filter(Boolean);
  return clientScreen({
    lines: [
      [
        'Не получилось сохранить этот номер.',
        ways.length && `Записаться можно ${ways.join(' или ')}.`,
      ]
        .filter(Boolean)
        .join(' '),
    ],
    buttons,
    keyboard: buttons.length ? null : 'menu',
  });
}
