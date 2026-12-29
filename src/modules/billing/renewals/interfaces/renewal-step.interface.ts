import { Prisma, RenewalConsent, RenewalProblem } from '@prisma/client';

/** What has to be done about a consent now. */
export interface RenewalStep {
  problem: RenewalProblem | null;
  /** Null without a problem: the card is being charged. */
  nextChargeAt: Date | null;
  /** Of the next charge; null: not known. */
  amount: Prisma.Decimal | null;
  /** The price the owners were told about long ago has come into force, or a higher one is told about now. */
  prices: Partial<
    Pick<RenewalConsent, 'amount' | 'newAmount' | 'newAmountNoticedAt'>
  >;
  /** Tell the owners about the higher price: from which charge it is taken. */
  priceNoticeFrom: Date | null;
  /** Tell the owners about the next charge. */
  announces: boolean;
  /** Another payment is awaited: what was told about the charge does not count, the owners hear about it anew. */
  forgetsTelling: boolean;
  /** Tell the owners that we wait for the payment by the invoice. */
  announcesWaiting: boolean;
  charges: boolean;
}
