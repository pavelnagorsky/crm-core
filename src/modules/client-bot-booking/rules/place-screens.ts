import { phoneTail } from '../../../shared/phone/phone-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pressButton,
  urlButton,
} from '../../client-bot/rules/client-screen.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { PlaceChoice } from '../interfaces/place-choice.interface.js';
import { choice } from './choice.js';
import { placeText } from './screen-text.js';

export function placesAnswer(
  places: readonly BotPlace[],
  next: PlaceChoice['next'],
): Pick<ClientBotAnswer, 'screen' | 'choices'> {
  return {
    screen: clientScreen({
      lines: [
        next === 'book' ? 'В какой филиал вас записать?' : 'Выберите филиал.',
      ],
    }),
    choices: places.map((place) =>
      choice(placeText(place), { do: 'place', locationId: place.id, next }),
    ),
  };
}

export function contactsScreen({
  salon,
  place,
  today,
  phone,
  hasOthers,
}: {
  salon: string;
  place: BotPlace;
  /** «Сегодня до 21:00» */
  today: string;
  /** Of the person. */
  phone: string | null;
  hasOthers: boolean;
}): ClientScreen {
  return clientScreen({
    title: hasOthers ? `${salon}, ${place.name}` : salon,
    lines: [place.address, today, place.phone].filter((line) => line !== null),
    notes: phone ? [`Ваш номер: ${phoneTail(phone)}`] : [],
    buttons: [
      ...(place.mapUrl ? [[urlButton('Как добраться', place.mapUrl)]] : []),
      ...(hasOthers
        ? [[pressButton('Сменить филиал', { do: 'locations' })]]
        : []),
      ...(phone ? [[pressButton('Забыть мой номер', { do: 'forget' })]] : []),
    ],
  });
}

/** The working hours of today; null: a day off. */
export function todayText(
  hours: { openMinute: number; closeMinute: number } | null,
  minute: number,
): string {
  if (!hours) return 'Сегодня закрыто';
  const { openMinute, closeMinute } = hours;
  // Open past midnight: the end is written as the time of the next day.
  const close = TimeUtils.minutesToHHmm(closeMinute % (24 * 60));
  if (minute < openMinute)
    return `Сегодня с ${TimeUtils.minutesToHHmm(openMinute)} до ${close}`;
  return minute < closeMinute ? `Сегодня до ${close}` : 'Сегодня уже закрыто';
}

export function forgetQuestion(phone: string): ClientScreen {
  return clientScreen({
    title: `Забыть номер ${phoneTail(phone)}?`,
    lines: [
      'Сообщения сюда больше не придут, напоминания салон пришлёт по SMS, если они включены. Записи останутся.',
    ],
    buttons: [
      [pressButton('Забыть номер', { do: 'forgetYes' }, 'danger')],
      [pressButton('Оставить', { do: 'forgetNo' })],
    ],
  });
}

export function forgottenScreen(): ClientScreen {
  return clientScreen({
    lines: [
      'Номер забыт. Чтобы увидеть записи, нажмите «Мои записи» и поделитесь номером.',
    ],
    buttons: [[pressButton('Мои записи', { do: 'bookings' })]],
  });
}
