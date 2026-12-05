import { BookingClientNotice } from '@prisma/client';

/** A pending notice to the client: what it says, when it goes and what the client knew before. */
export type BookingNoticeState = Pick<
  BookingClientNotice,
  'type' | 'sendAt' | 'fromStartAt' | 'fromTotal'
>;
