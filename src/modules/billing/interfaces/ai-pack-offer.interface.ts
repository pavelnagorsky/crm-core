import { Prisma } from '@prisma/client';

/** A pack a business may buy today; without prices: «Написать нам». */
export interface AiPackOffer {
  dialogs: number;
  /** Agreed for this business. */
  isOwn: boolean;
  currency: string | null;
  month: Prisma.Decimal | null;
  year: Prisma.Decimal | null;
}
