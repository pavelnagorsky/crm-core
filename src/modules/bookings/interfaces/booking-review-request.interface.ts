import { EmailMessage, SmsMessage } from '@prisma/client';

/** The review request of a completed visit, for its card. */
export interface BookingReviewRequest {
  /** The client link (and the review form) works until then. */
  linkExpiresAt: Date;
  /** The newest review request email; null when none was queued. */
  email: EmailMessage | null;
  /** The newest review request SMS; null when none was queued. */
  sms: SmsMessage | null;
}
