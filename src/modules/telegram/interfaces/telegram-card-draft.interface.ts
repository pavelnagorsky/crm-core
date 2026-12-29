import { Prisma } from '@prisma/client';
import { TelegramCardKind } from '../enums/telegram-card-kind.enum.js';

/** A card to send. */
export interface TelegramCardDraft {
  /** Given when somebody has to know it before the card is made. */
  id?: string;
  linkId: string;
  kind: TelegramCardKind;
  /** The same key never makes a second card; null: every call makes one. */
  dedupeKey: string | null;
  brandId: string;
  locationId: string | null;
  bookingId: string | null;
  sourceId: string | null;
  /** Facts the builder needs besides the current state. */
  payload: Prisma.InputJsonObject;
  /** Without a sound. */
  silent: boolean;
  sendAt: Date;
  /** Not sent for the first time after it. */
  expiresAt: Date | null;
}
