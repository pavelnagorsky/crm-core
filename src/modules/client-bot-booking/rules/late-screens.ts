import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pressButton,
} from '../../client-bot/rules/client-screen.js';
import { LATE_MINUTES } from '../constants/client-bot-booking.constants.js';
import { LateChoice } from '../interfaces/late-choice.interface.js';

export function howLateAnswer(
  bookingId: string,
): Pick<ClientBotAnswer, 'screen' | 'choices'> {
  return {
    screen: clientScreen({ lines: ['На сколько задержитесь?'] }),
    choices: LATE_MINUTES.map((minutes) => ({
      label: `${minutes} минут`,
      value: { do: 'lateBy', bookingId, minutes } satisfies LateChoice,
      style: null,
      row: 'minutes',
    })),
  };
}

export function lateToldScreen(
  minutes: number,
  phone: string | null,
): ClientScreen {
  return clientScreen({
    tone: 'wait',
    lines: [`Передал салону, что вы задержитесь на ${minutes} минут.`],
    notes: phone ? [`Если дольше, позвоните: ${phone}`] : [],
  });
}

/** The team has heard several times: the rest is quicker by a call. */
export function lateTooOftenScreen(phone: string | null): ClientScreen {
  return clientScreen({
    lines: [
      phone
        ? 'Салон уже знает, что вы задержитесь. Если планы снова изменились, позвоните.'
        : 'Салон уже знает, что вы задержитесь. Если планы снова изменились, напишите администратору.',
    ],
    notes: phone ? [phone] : [],
    buttons: phone ? [] : [[pressButton('Администратор', { do: 'admin' })]],
  });
}

export function lateTestScreen(): ClientScreen {
  return clientScreen({
    tone: 'check',
    title: 'Это проверка, салон не беспокоим',
    lines: ['Клиент увидел бы здесь: «Передал салону».'],
  });
}

/** «Ждём» of the salon. */
export function salonWaitsScreen(minutes: number): ClientScreen {
  return clientScreen({
    tone: 'good',
    title: 'Салон ждёт вас',
    lines: [`Там знают, что вы задержитесь на ${minutes} минут.`],
  });
}

/** Too early or too late to say it. */
export function notLateScreen(): ClientScreen {
  return clientScreen({
    lines: ['Сказать об опоздании по этой записи сейчас нельзя.'],
    buttons: [
      [pressButton('Мои записи', { do: 'bookings' })],
      [pressButton('Администратор', { do: 'admin' })],
    ],
  });
}
