import { Client } from '@prisma/client';
import { ResolvedBookingClient } from './resolved-booking-client.interface.js';

/**
 * The client of a new booking as known before its transaction. A client found or created by
 * phone is resolved again in the transaction (`byPhone`), so a failed booking leaves no
 * client behind.
 */
export interface BookingClientDraft {
  /** Picked, found by phone, or anonymous; id null for a new phone and an anonymous visit. */
  known: ResolvedBookingClient;
  /** The client picked in the booking dialog (clientId) or linked to a guest of the bot; null otherwise. */
  picked: Client | null;
  /** Find or create the client by this phone in the transaction; null when picked or anonymous. */
  byPhone: {
    phone: string;
    firstName: string;
    lastName: string;
    email: string | null;
  } | null;
}
