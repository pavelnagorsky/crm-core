import { EarningChangeReason, Prisma, StaffEarningType } from '@prisma/client';
import { CommissionSourceRefs } from './commission-source-refs.interface.js';

/**
 * One line a commission is earned from, as it is now (docs/refactoring-plan.md, D1): an item of a
 * visit, a product line, a sold certificate or abonement, a rate of a group session. The payroll sync turns it into a target
 * and writes the difference with what the line has earned so far.
 */
export interface CommissionSourceLine {
  /** `booking-item:<id>`, `order-item:<id>` or `group-session:<id>:session|attendees`. */
  lineKey: string;
  type: StaffEarningType;
  /** Who earns from the line now; null - nobody (a line without a seller). */
  staffId: string | null;
  /** False: the line earns nothing (visit not completed, cancelled or deleted; line voided). */
  active: boolean;
  /** The location day of the line: the visit day or the day of the sale. */
  originalOn: Date;
  /** Why a correction of the line is written, by the state of its source. */
  correctionReason: EarningChangeReason;
  description: string;
  refs: CommissionSourceRefs;

  /** SERVICE_COMMISSION: the price layers of the visit item. */
  serviceId?: string;
  customPrice?: Prisma.Decimal | null;
  chargedPrice?: Prisma.Decimal;
  listPrice?: Prisma.Decimal;
  abonementVisitPrice?: Prisma.Decimal | null;

  /** PRODUCT_COMMISSION: the sold line and what posted returns took back. */
  lineTotal?: Prisma.Decimal;
  listLineTotal?: Prisma.Decimal;
  quantity?: Prisma.Decimal;
  returnedQuantity?: Prisma.Decimal;
  returnedLineTotal?: Prisma.Decimal;

  /** LOYALTY_SALE_COMMISSION: the price of the certificate or abonement and the money returned. */
  price?: Prisma.Decimal;
  refundedAmount?: Prisma.Decimal;

  /** GROUP_ATTENDEE_RATE: the people who came to the session. */
  attendees?: number;

  /**
   * The share of the line in the bonus part of its payment (docs/loyalty-stage2-api.md, sections 6
   * and 13), taken out of the base when the plan excludes it (`excludeBonusPaidPart`).
   */
  bonusPart?: Prisma.Decimal;
}
