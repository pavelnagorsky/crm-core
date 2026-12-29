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
  /** The payment by the invoice is awaited: what was told about the charge does not count any more. */
  waitsForInvoice: boolean;
  /** Tell the owners so. */
  announcesWaiting: boolean;
  charges: boolean;
}
