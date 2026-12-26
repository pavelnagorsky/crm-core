import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { clientScreen } from '../../client-bot/rules/client-screen.js';

export function askNameScreen(): ClientScreen {
  return clientScreen({ lines: ['Напишите, как вас зовут.'] });
}

export function askForWhomScreen(): ClientScreen {
  return clientScreen({
    lines: ['Для кого запись? Напишите имя, например: дочь Маша.'],
  });
}
