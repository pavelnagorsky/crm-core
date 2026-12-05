import { Prisma } from '@prisma/client';
import { Sold } from '../../loyalty/interfaces/sold.interface.js';
import { ABONEMENT_DETAIL_INCLUDE } from '../constants/abonement-row.include.js';

/** An abonement row with the sale order and the seller. Sale columns narrowed (`soldAccount`). */
export type AbonementDetailRow = Sold<
  Prisma.LoyaltyAccountGetPayload<{
    include: typeof ABONEMENT_DETAIL_INCLUDE;
  }>
>;
