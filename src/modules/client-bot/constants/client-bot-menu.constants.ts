import { ClientPress } from '../interfaces/client-press.type.js';

/** Words of the menu under the input field, as the process draws them: for the conversation in the cabinet. */
export const CLIENT_BOT_MENU: Partial<Record<ClientPress['do'], string>> = {
  book: 'Записаться',
  bookings: 'Мои записи',
  contacts: 'Контакты',
  admin: 'Администратор',
};
