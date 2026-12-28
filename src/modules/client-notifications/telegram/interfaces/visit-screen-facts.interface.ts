import { BookingStatus } from '@prisma/client';
import { BookingCardFacts } from './booking-card-facts.interface.js';

/** A booking as a message of the bot shows it. */
export interface VisitScreenFacts extends BookingCardFacts {
  bookingId: string;
  status: BookingStatus;
  /** The client may still move and cancel it by the rules of the location. */
  canChange: boolean;
  mapUrl: string | null;
  /** Where staff moved it from. */
  previousStartAt: Date | null;
  /** «Напомню за день»: such a reminder will come here. */
  remindsDayBefore: boolean;
  /** Why the session was cancelled. */
  reason: string | null;
}
