import { createHash } from 'node:crypto';
import { TelegramScreen } from '../interfaces/telegram-screen.type.js';

/** Of everything the bot gets, the version of the booking included: a new version always edits the message. */
export function screenHash(screen: TelegramScreen): string {
  return createHash('sha256').update(JSON.stringify(screen)).digest('hex');
}
