import {
  SubscriptionPaymentProvider,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';

/** The admin payments: the same for the list and the export. */
export interface PaymentFilter {
  status?: SubscriptionPaymentStatus[];
  provider?: SubscriptionPaymentProvider[];
  purpose?: SubscriptionPaymentPurpose;
  brandId?: string;
  /** By `paidAt` of a paid payment and by `createdAt` of the others; `to` is exclusive. */
  from?: Date;
  to?: Date;
  /** A payment number or a text that `brandIds` were found by. */
  search?: { number: number | null; brandIds: string[] };
}
