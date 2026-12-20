import { Prisma } from '@prisma/client';

/** A group session as a guest sees it in the schedule. */
export interface PublicGroupSession {
  id: string;
  serviceId: string;
  staffId: string;
  staffName: string;
  /** HH:mm in the location timezone. */
  time: string;
  endTime: string;
  /** Online: of one seat. Moving a booking: of the whole booking in this session. */
  price: Prisma.Decimal;
  listPrice: Prisma.Decimal | null;
  promotionId: string | null;
  /** Seats a guest may take; 0 - the session is full. */
  seatsLeft: number;
  /** A full session takes guests into its waitlist until then; null otherwise. */
  waitlistUntil: Date | null;
}
