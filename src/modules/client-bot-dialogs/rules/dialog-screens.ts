import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pressButton,
} from '../../client-bot/rules/client-screen.js';
import { BotPlace } from '../../client-bot-booking/interfaces/bot-place.interface.js';
import { placeText } from '../../client-bot-booking/rules/screen-text.js';
import { pageButtons } from '../../client-bot-booking/rules/visit-screens.js';
import { DialogChoice } from '../interfaces/dialog-choice.type.js';

type Answer = Pick<ClientBotAnswer, 'screen' | 'choices'>;

const ADMIN = [pressButton('Администратор', { do: 'admin' })];

/** The AI does not answer now: everything else in the bot works. */
export function buttonsScreen(place: BotPlace | null): ClientScreen {
  return clientScreen({
    lines: ['Чтобы записаться, выберите время на странице.'],
    buttons: [
      ...pageButtons(place, 'Записаться'),
      [pressButton('Мои записи', { do: 'bookings' })],
      ADMIN,
    ],
  });
}

/** Many people without a phone have written today. */
export function phoneToGoOnScreen({ pageUrl }: BotPlace): ClientScreen {
  return clientScreen({
    lines: [
      pageUrl
        ? 'Поделитесь номером, и продолжим. Или выберите время на странице записи.'
        : 'Поделитесь номером, и продолжим.',
    ],
    // Telegram takes either buttons or the one that shares a phone.
    notes: pageUrl ? [pageUrl] : [],
    keyboard: 'phone',
  });
}

export function brokenScreen(place: BotPlace | null): ClientScreen {
  return clientScreen({
    lines: ['Не получилось ответить. Попробуйте ещё раз.'],
    buttons: [...pageButtons(place), ADMIN],
  });
}

export function offTopicScreen(): ClientScreen {
  return clientScreen({
    lines: ['Я помогаю только с записью в салон. На что вас записать?'],
  });
}

export function onlyTextScreen(hasDialogs: boolean): ClientScreen {
  return clientScreen({
    lines: [
      hasDialogs
        ? 'Я понимаю только текст. Напишите, пожалуйста, словами.'
        : 'Я понимаю только кнопки.',
    ],
    buttons: hasDialogs
      ? []
      : [
          [pressButton('Записаться', { do: 'book' })],
          [pressButton('Мои записи', { do: 'bookings' })],
          ADMIN,
        ],
  });
}

/** Words of the model, with buttons that say the next words of the person. */
export function sayingAnswer(text: string, choices: readonly string[]): Answer {
  return {
    screen: clientScreen({ lines: text.split('\n') }),
    choices: choices.map((label) =>
      dialogChoice(label, { do: 'say', text: label }),
    ),
  };
}

/** A question about the location before the first answer. */
export function whichPlaceAnswer(places: readonly BotPlace[]): Answer {
  return {
    screen: clientScreen({ lines: ['В какой филиал вас записать?'] }),
    choices: places.map((place) =>
      dialogChoice(placeText(place), { do: 'talkPlace', locationId: place.id }),
    ),
  };
}

function dialogChoice(label: string, value: DialogChoice) {
  return { label, value: { ...value } };
}
