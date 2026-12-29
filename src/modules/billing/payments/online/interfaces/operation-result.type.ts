import { OnlineOutcome } from '../enums/online-outcome.enum.js';
import { OnlineDecline } from './online-decline.interface.js';
import { OnlineTransaction } from './online-transaction.interface.js';

/**
 * Answer to a charge or a refund. Without a transaction it was either refused before it began, or its fate is unknown:
 * then look it up by the operation id before doing anything else.
 */
export type OperationResult =
  | { outcome: OnlineOutcome; transaction: OnlineTransaction }
  | {
      outcome: OnlineOutcome.DECLINED;
      transaction: null;
      decline: OnlineDecline;
    }
  | { outcome: OnlineOutcome.UNKNOWN; transaction: null };
