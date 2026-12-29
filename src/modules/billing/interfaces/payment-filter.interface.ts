import {
  PaymentSource,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';

/** The admin payments: the same for the list and the export. */
export interface PaymentFilter {
  status?: SubscriptionPaymentStatus[];
  source?: PaymentSource[];
  purpose?: SubscriptionPaymentPurpose[];
  brandId?: string;
  /** Only with money nobody has decided about. */
  unresolvedMoney?: boolean;
  /** By `paidAt` of a paid payment and by `createdAt` of the others; `to` is exclusive. */
  from?: Date;
  to?: Date;
  /** A payment number or a text that `brandIds` were found by. */
  search?: { number: number | null; brandIds: string[] };
}
