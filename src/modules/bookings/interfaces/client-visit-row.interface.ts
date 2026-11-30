import { Prisma } from '@prisma/client';

/** A completed visit of a client: the services part only, products come with its order. */
export interface ClientVisitRow {
  bookingId: string;
  locationId: string;
  startAt: Date;
  /** Sum of `customPrice ?? chargedPrice` of its items. */
  services: Prisma.Decimal;
  /** Sum of `discountTotal` of the items without their own price. */
  discount: Prisma.Decimal;
}
