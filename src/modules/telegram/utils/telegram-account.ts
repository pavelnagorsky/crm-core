import { TelegramContact } from '../interfaces/telegram-contact.interface.js';

type Account = Pick<TelegramContact, 'name' | 'username'>;

/** «@olga», or the name of a Telegram without a username. */
export function shortAccount({ name, username }: Account): string {
  return username ? `@${username}` : name;
}

/** «Ольга (@olga)». */
export function fullAccount({ name, username }: Account): string {
  return username ? `${name} (@${username})` : name;
}
