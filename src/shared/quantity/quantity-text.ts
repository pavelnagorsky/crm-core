import { Prisma } from '@prisma/client';

const QUANTITY = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

/** A stock or sold quantity as people write it: «2», «1,5», «0,25». */
export function quantityText(value: Prisma.Decimal | string | number): string {
  return QUANTITY.format(Number(value));
}
