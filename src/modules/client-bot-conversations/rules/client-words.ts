import { timeText, calendarDayText } from '../../../shared/time/date-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientBotMessageKind } from '../../client-bot/enums/client-bot-message-kind.enum.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pressButton,
} from '../../client-bot/rules/client-screen.js';
import { BotPlace } from '../../client-bot-booking/interfaces/bot-place.interface.js';
import { placeText } from '../../client-bot-booking/rules/screen-text.js';
import { locationHoursOn } from '../../location/hours/rules/hours-on-date.rules.js';
import { TextSpan } from '../../client-bot/interfaces/text-span.interface.js';
import { STAFF_AUTHOR } from '../constants/conversation.constants.js';
import { AdminPlaceChoice } from '../interfaces/admin-place-choice.interface.js';
import { WorkSchedule } from '../interfaces/work-schedule.interface.js';
import { openingTime } from './working-time.js';

const WEEK_DAYS = 7;
/** «в понедельник», from Monday. */
const ON_WEEKDAY = [
  'в понедельник',
  'во вторник',
  'в среду',
  'в четверг',
  'в пятницу',
  'в субботу',
  'в воскресенье',
];

export const PASSED = 'Передал администратору, ответ придёт сюда.';

export function promptScreen(): ClientScreen {
  return clientScreen({ lines: ['Напишите вопрос, передам администратору.'] });
}

export function whichPlaceAnswer(
  places: readonly BotPlace[],
): Pick<ClientBotAnswer, 'screen' | 'choices'> {
  return {
    screen: clientScreen({ lines: ['В какой филиал передать вопрос?'] }),
    choices: places.map((place) => ({
      label: placeText(place),
      value: {
        do: 'adminPlace',
        locationId: place.id,
      } satisfies AdminPlaceChoice,
      style: null,
    })),
  };
}

/** What a client reads when the question is passed on: never an offer, it may be a complaint. */
export function passedText(schedule: WorkSchedule, now: Date): string {
  const opening = openingTime(schedule, now);
  if (opening)
    return `Передал администратору. ${closedText(schedule, opening, now)}`;
  return PASSED;
}

/** The kind says that nobody has answered yet: `ClientBotWords`. */
export function passedAnswer(
  text: string,
): Pick<ClientBotAnswer, 'screen' | 'kind'> {
  return {
    screen: clientScreen({ lines: [text] }),
    kind: ClientBotMessageKind.PASSED_ON,
  };
}

/** A bot that is not opened yet: nobody of the salon is disturbed. */
export function testScreen(text: string): ClientScreen {
  return clientScreen({
    lines: [
      'Это проверка, администратора не беспокоим. Клиент увидит:',
      `«${text}»`,
    ],
  });
}

export function photoQuestion(messageId: string): ClientScreen {
  return clientScreen({
    lines: ['Фото я не вижу. Показать его администратору?'],
    buttons: [
      [
        pressButton('Показать администратору', {
          do: 'showAdmin',
          id: messageId,
        }),
      ],
    ],
  });
}

/** Nobody of the salon answers here. */
export function callSalonScreen(phone: string | null): ClientScreen {
  return clientScreen({
    lines: [
      phone
        ? `Администратор сейчас не ответит в чате. Позвоните в салон: ${phone}`
        : 'Администратор сейчас не ответит в чате. Позвоните, пожалуйста, в салон.',
    ],
  });
}

export function noAnswerScreen(phone: string | null): ClientScreen {
  return clientScreen({
    lines: [
      phone
        ? `Администратор пока не ответил. Можно позвонить в салон: ${phone}`
        : 'Администратор пока не ответил. Можно позвонить в салон.',
    ],
    buttons: [
      [pressButton('Записаться', { do: 'book' })],
      [pressButton('Мои записи', { do: 'bookings' })],
    ],
  });
}

export function staffAnswerScreen(
  lines: TextSpan[][],
  photoUrl: string | null,
): ClientScreen {
  return clientScreen({ author: STAFF_AUTHOR, lines, photoUrl });
}

/** «Салон уже закрыт, ответят завтра после 10:00.» */
function closedText(
  { hours, timezone }: WorkSchedule,
  opening: Date,
  now: Date,
): string {
  const today = TimeUtils.zonedDateStr(now, timezone);
  const day = TimeUtils.zonedDateStr(opening, timezone);
  const time = timeText(opening, timezone);
  if (day === today) return `Салон ещё закрыт, ответят сегодня после ${time}.`;
  const closed = locationHoursOn(hours, today).day
    ? 'Салон уже закрыт'
    : 'Салон сегодня не работает';
  return `${closed}, ответят ${dayWords(day, today, timezone, now)} после ${time}.`;
}

function dayWords(
  day: string,
  today: string,
  timezone: string,
  now: Date,
): string {
  if (day === TimeUtils.addDaysStr(today, 1)) return 'завтра';
  if (day >= TimeUtils.addDaysStr(today, WEEK_DAYS))
    return calendarDayText(day, timezone, now);
  const [year, month, date] = day.split('-').map(Number);
  return ON_WEEKDAY[TimeUtils.isoWeekday(year, month, date) - 1];
}
