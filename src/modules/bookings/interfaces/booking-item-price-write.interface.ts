import { Prisma } from '@prisma/client';
import { ServicePriceAdjustment } from '../../pricing/interfaces/service-price-adjustment.interface.js';
import { BookingItemAbonement } from './booking-item-abonement.interface.js';
import { BookingItemDiscountChoice } from './booking-item-discount-choice.interface.js';

/** New price layers of a booking item, as an edit writes them (BookingRepricingService). */
export interface BookingItemPriceWrite
  extends Partial<BookingItemDiscountChoice>,
    Partial<BookingItemAbonement> {
  basePrice: Prisma.Decimal;
  staffPrice: Prisma.Decimal;
  listPrice: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  chargedPrice: Prisma.Decimal;
  customPrice: Prisma.Decimal | null;
  priceAdjustments: {
    deleteMany: Record<string, never>;
    create: ServicePriceAdjustment[];
  };
  outsideBundle?: boolean;
}
