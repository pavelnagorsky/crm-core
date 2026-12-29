import { BookingStatus } from '@prisma/client';
import { BookingCardFacts } from './booking-card-facts.interface.js';
import { VisitActions } from './visit-actions.interface.js';

/** A booking as a message of the bot shows it. */
export interface VisitScreenFacts extends BookingCardFacts, VisitActions {
  bookingId: string;
  status: BookingStatus;
  mapUrl: string | null;
  /** Where staff moved it from. */
  previousStartAt: Date | null;
  /** «Напомню за день»: such a reminder will come here. */
  remindsDayBefore: boolean;
  /** Why the session was cancelled. */
  reason: string | null;
}
