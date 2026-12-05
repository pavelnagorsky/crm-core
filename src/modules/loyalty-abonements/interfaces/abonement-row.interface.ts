import { Prisma } from '@prisma/client';
import { Sold } from '../../loyalty/interfaces/sold.interface.js';
import { ABONEMENT_ROW_INCLUDE } from '../constants/abonement-row.include.js';

/** An abonement with its client, sale location, details, counters and freezes. Sale columns narrowed (`soldAccount`). */
export type AbonementRow = Sold<
  Prisma.LoyaltyAccountGetPayload<{
    include: typeof ABONEMENT_ROW_INCLUDE;
  }>
>;
