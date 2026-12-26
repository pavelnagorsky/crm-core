import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pressButton,
} from '../../client-bot/rules/client-screen.js';
import { DraftRefusal } from '../enums/draft-refusal.enum.js';
import { VisitLimit } from '../enums/visit-limit.enum.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { pageButtons } from './visit-screens.js';

const LIMITS: Record<VisitLimit, string> = {
  [VisitLimit.DAY]: 'Вы уже записались 3 раза за сутки.',
  [VisitLimit.UPCOMING]: 'У вас уже 5 будущих записей.',
  [VisitLimit.SESSIONS]: 'У вас уже 12 будущих занятий.',
};

/** Online booking is closed: only the phone is left. */
export function closedScreen(phone: string | null): ClientScreen {
  return clientScreen({
    lines: [
      phone
        ? `Онлайн-запись сейчас закрыта. Запишитесь по телефону: ${phone}`
        : 'Онлайн-запись сейчас закрыта.',
    ],
    buttons: [[pressButton('Мои записи', { do: 'bookings' })]],
  });
}

/** No reason is named. */
export function callUsScreen(phone: string | null): ClientScreen {
  return clientScreen({
    lines: [
      phone
        ? `Запишитесь, пожалуйста, по телефону: ${phone}`
        : 'Запишитесь, пожалуйста, по телефону салона.',
    ],
  });
}

export function limitScreen(place: BotPlace, limit: VisitLimit): ClientScreen {
  return clientScreen({
    lines: [`${LIMITS[limit]} Ещё раз записаться можно на странице.`],
    buttons: pageButtons(place),
  });
}

export function noServiceScreen(place: BotPlace): ClientScreen {
  return clientScreen({
    lines: ['Этой услуги уже нет. Напишите, на что вас записать.'],
    buttons: pageButtons(place),
  });
}

export function alreadyInClassScreen(): ClientScreen {
  return clientScreen({
    lines: ['Вы уже записаны на это занятие.'],
    buttons: [[pressButton('Мои записи', { do: 'bookings' })]],
  });
}

export function badCertificateScreen(): ClientScreen {
  return clientScreen({
    lines: [
      'Сертификат с таким кодом не подошёл. Проверьте код и пришлите его ещё раз или запишитесь без него.',
    ],
  });
}

/** `draftId`: the same card may be confirmed again, it never books twice. */
export function failedScreen(
  place: BotPlace | null,
  draftId?: string,
): ClientScreen {
  return clientScreen({
    lines: [
      place?.pageUrl
        ? 'Не получилось записать. Попробуйте ещё раз или выберите время на странице.'
        : 'Не получилось записать. Попробуйте ещё раз.',
    ],
    buttons: [
      ...(draftId
        ? [[pressButton('Попробовать ещё раз', { do: 'confirm', id: draftId })]]
        : []),
      ...pageButtons(place),
    ],
  });
}

/** Why the booking said no, when there is nothing else to offer. */
export function refusalScreen(
  refusal: DraftRefusal | null,
  place: BotPlace,
  error?: unknown,
): ClientScreen {
  switch (refusal) {
    case DraftRefusal.BANNED:
      return callUsScreen(place.phone);
    case DraftRefusal.CLOSED:
      return closedScreen(place.phone);
    case DraftRefusal.NO_SERVICE:
      return noServiceScreen(place);
    case DraftRefusal.ALREADY_THERE:
      return alreadyInClassScreen();
    case DraftRefusal.CERTIFICATE:
      return badCertificateScreen();
    case DraftRefusal.LIMIT:
      return limitScreen(
        place,
        ((error as AppException).payload as { limit: VisitLimit }).limit,
      );
    default:
      return failedScreen(place);
  }
}
