import { Client } from '@prisma/client';
import { ClientVisitsOf } from '../../bookings/interfaces/client-visits-of.interface.js';

/** Who is in the chat. */
export interface BotGuest {
  /** Confirmed; null: not shared yet. */
  phone: string | null;
  /** Their card: the one staff tied, else the one with the phone; null: new to the salon. */
  client: Client | null;
  /** Tied by staff: the booking goes to it whatever its phone is. */
  isLinked: boolean;
  isBanned: boolean;
  visits: ClientVisitsOf;
}
