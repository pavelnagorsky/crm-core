import { PlatformRequestMessage } from '@prisma/client';
import { ReplyDeliveryStatus } from '../enums/reply-delivery-status.enum.js';

export interface RequestMessageView {
  message: PlatformRequestMessage;
  /** The administrator who answered or wrote down the client's words. */
  writtenBy: string | null;
  /** Null: not a letter, or its outcome is no longer known. */
  delivery: ReplyDeliveryStatus | null;
}
