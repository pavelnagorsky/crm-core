import { Prisma } from '@prisma/client';

/** A message to a person of a bot; its words are made when it is sent. */
export interface ClientBotMessageDraft {
  /** Known beforehand when its own buttons name it. */
  id?: string;
  chatId: string;
  kind: string;
  payload?: Prisma.InputJsonObject;
  bookingId?: string;
  dialogId?: string;
  /** Written by a person of the salon. */
  staffUserId?: string;
  /** The picture of `staffUserId`, kept as the photos of clients are. */
  photoKey?: string;
  reminderKey?: string;
  /** The same key is sent once. */
  dedupeKey?: string;
  silent?: boolean;
  sendAt?: Date;
  /** Not sent for the first time after this moment. */
  expiresAt?: Date;
}
