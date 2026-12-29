import { Prisma } from '@prisma/client';
import { OnlineOutcome } from '../enums/online-outcome.enum.js';
import { OnlineTransactionKind } from '../enums/online-transaction-kind.enum.js';
import { OnlineCard } from './online-card.interface.js';
import { OnlineDecline } from './online-decline.interface.js';

/** One movement of money, as the provider reports it on our request. */
export interface OnlineTransaction {
  uid: string;
  /** Of a refund or a dispute: the payment it belongs to. */
  parentUid: string | null;
  /** The id we gave the operation. */
  operationId: string | null;
  kind: OnlineTransactionKind;
  outcome: OnlineOutcome;
  amount: Prisma.Decimal;
  currency: string;
  isTest: boolean;
  paidAt: Date | null;
  card: OnlineCard | null;
  /** Lets us charge the card again. A secret: encrypt it, never log it. */
  savedCardRef: string | null;
  /** Opens without signing in: show it only to people with billing rights. */
  receiptUrl: string | null;
  decline: OnlineDecline | null;
}
