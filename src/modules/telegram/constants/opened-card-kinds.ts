import { TelegramCardKind } from '../enums/telegram-card-kind.enum.js';

/** Screens a person opened, not messages sent to them. */
export const OPENED_CARD_KINDS: string[] = [
  TelegramCardKind.BOOKING,
  TelegramCardKind.CLIENT,
];
