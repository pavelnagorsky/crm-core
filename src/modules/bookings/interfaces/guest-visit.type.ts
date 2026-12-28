import { Prisma } from '@prisma/client';
import { guestVisitSelect } from '../constants/guest-visit.select.js';

export type GuestVisit = Prisma.BookingGetPayload<{
  select: typeof guestVisitSelect;
}>;
