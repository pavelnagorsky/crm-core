import { Prisma } from '@prisma/client';
import { ABONEMENT_DETAIL_INCLUDE } from '../constants/abonement-row.include.js';

/** An abonement row with the sale order and the seller. */
export type AbonementDetailRow = Prisma.LoyaltyAccountGetPayload<{
  include: typeof ABONEMENT_DETAIL_INCLUDE;
}>;
