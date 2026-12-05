import { BookingStatus, Prisma } from '@prisma/client';

/** The booking before a staff move: the "was" of a move notice. */
export interface BookingNoticeBefore {
  status: BookingStatus;
  startAt: Date;
  /** Services total (customPrice ?? chargedPrice) before the move. */
  servicesTotal: Prisma.Decimal;
}
