import { ProductUnit } from '@prisma/client';

/** A product that fell to or below its minimum, as of the event; quantities at the inventory scale. */
export interface StaffNoticeProduct {
  name: string;
  unit: ProductUnit;
  quantityOnHand: string;
  reorderLevel: string;
}
