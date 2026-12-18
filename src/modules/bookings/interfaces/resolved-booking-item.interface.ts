import { Prisma, StaffKind } from '@prisma/client';
import { ServicePriceAdjustment } from '../../pricing/interfaces/service-price-adjustment.interface.js';
import { BookingItemAbonement } from './booking-item-abonement.interface.js';
import { BookingItemDiscountChoice } from './booking-item-discount-choice.interface.js';

/**
 * With the discount the administrator picked for the line (null = AUTO, online always) and the
 * abonement the line goes by.
 */
export interface ResolvedBookingItem
  extends BookingItemDiscountChoice, BookingItemAbonement {
  serviceId: string;
  staffId: string;
  sortOrder: number;
  stage: number;
  clientShare: boolean;
  /** Guests on a resource line (docs/resources-rental-tech.md, 6), 1 elsewhere. */
  people: number;
  startAt: Date;
  endAt: Date;
  serviceTitle: string;
  serviceDuration: number;
  /** Price layers from PricingFacade, see BookingItem in schema.prisma. */
  basePrice: Prisma.Decimal;
  staffPrice: Prisma.Decimal;
  listPrice: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  chargedPrice: Prisma.Decimal;
  customPrice: Prisma.Decimal | null;
  priceAdjustments: ServicePriceAdjustment[];
  staffName: string;
  /** Kind of the performer, copied from its Staff row. */
  staffKind: StaffKind;
}
