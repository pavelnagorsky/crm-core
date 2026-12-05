import { Prisma } from '@prisma/client';

/** An abonement of a priced sale: the template price is its price. */
export interface AbonementPricingLine {
  templateId: string;
  title: string;
  amount: Prisma.Decimal;
  sellerStaffId: string | null;
}
