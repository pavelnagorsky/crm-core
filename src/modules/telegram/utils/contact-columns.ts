import { TelegramLink } from '@prisma/client';
import { TELEGRAM_NAME_LENGTH } from '../constants/telegram.constants.js';
import { TelegramContact } from '../interfaces/telegram-contact.interface.js';

/** Columns of a link that follow the person's Telegram. */
export function contactColumns(
  contact: TelegramContact,
): Pick<TelegramLink, 'chatId' | 'username' | 'name'> {
  return {
    chatId: contact.chatId,
    username: contact.username,
    // By characters: half of an emoji is not valid text.
    name: Array.from(contact.name).slice(0, TELEGRAM_NAME_LENGTH).join(''),
  };
}
