import { TelegramCardKind } from '../enums/telegram-card-kind.enum.js';

/** Screens a person opened, not messages sent to them. */
export const OPENED_CARD_KINDS: string[] = [
  TelegramCardKind.BOOKING,
  TelegramCardKind.CLIENT,
];

/** Cards with the number of a client: it leaves the chat with the access of the person. */
export const CLIENT_CARD_KINDS: string[] = [
  ...OPENED_CARD_KINDS,
  TelegramCardKind.CLIENT_QUESTION,
];
