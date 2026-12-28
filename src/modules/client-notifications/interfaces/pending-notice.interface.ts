import { BookingClientNoticeType } from '@prisma/client';
import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';

/** A notice to the client that is waiting for its time (or will be after the change just made). */
export interface PendingNotice {
  type: BookingClientNoticeType;
  sendAt: Date;
  /** Where it goes beside the email; null - nowhere. */
  channel: ClientNoticeChannel | null;
  /** The email goes: the client has an address and the location sends it. */
  email: boolean;
}
