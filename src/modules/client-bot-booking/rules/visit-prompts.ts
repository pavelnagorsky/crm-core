import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pressButton,
} from '../../client-bot/rules/client-screen.js';

/** `draftId`: the card it was asked from; missing: there is no card without a name. */
export function askNameScreen(draftId?: string): ClientScreen {
  return clientScreen({
    lines: ['Напишите, как вас зовут.'],
    buttons: draftId
      ? [
          [
            pressButton('Назад к записи', {
              do: 'backToVisit',
              id: draftId,
            }),
          ],
        ]
      : [],
  });
}

export function askForWhomScreen(draftId: string): ClientScreen {
  return clientScreen({
    lines: ['Для кого запись? Напишите имя, например: дочь Маша.'],
    buttons: [
      [pressButton('Записать меня', { do: 'backToVisit', id: draftId })],
    ],
  });
}
