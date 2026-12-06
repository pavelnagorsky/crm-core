import { Client } from '@prisma/client';
import { ResolvedBookingClient } from '../interfaces/resolved-booking-client.interface.js';

/** The client fields a booking copies. */
export function bookingClient(client: Client): ResolvedBookingClient {
  return {
    id: client.id,
    firstName: client.firstName,
    lastName: client.lastName,
    phone: client.phone,
    email: client.email,
    bannedAt: client.bannedAt,
  };
}
