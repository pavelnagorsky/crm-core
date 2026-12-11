import { BookingClientNoticeType } from '@prisma/client';

/** A notice to the client that is waiting for its time (or will be after the change just made). */
export interface PendingNotice {
  type: BookingClientNoticeType;
  sendAt: Date;
}
