import { Prisma } from '@prisma/client';
import { ABONEMENT_ROW_INCLUDE } from '../constants/abonement-row.include.js';

/** An abonement with its client, sale location, details, counters and freezes. */
export type AbonementRow = Prisma.LoyaltyAccountGetPayload<{
  include: typeof ABONEMENT_ROW_INCLUDE;
}>;
