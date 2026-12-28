import { Prisma } from '@prisma/client';

/**
 * A guest whose phone was confirmed outside the booking page: in the bot of the salon. Set only
 * in code (`client-bot-booking`); no request body has it.
 */
export interface TrustedBookingGuest {
  /** The confirmed phone, the phone of the booking. */
  phone: string;
  /** The client card the guest is linked to; null - the client of the phone. */
  clientId: string | null;
  /**
   * The limits of a person, in the booking transaction, in place of the phone check. Takes
   * its own lock (CLAUDE.md, «Lock order»). Not called for a draft.
   */
  admitVisit: (tx: Prisma.TransactionClient) => Promise<void>;
  /** Agrees to whatever the visit costs: `expectedTotal` is not looked at (a history import). */
  acceptsAnyTotal?: boolean;
}
