import { Booking } from '@prisma/client';

export type LateBooking = Pick<Booking, 'id' | 'locationId' | 'startAt'>;
