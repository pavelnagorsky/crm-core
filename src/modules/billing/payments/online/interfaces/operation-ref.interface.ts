import { OnlineTransactionKind } from '../enums/online-transaction-kind.enum.js';

/** What a provider needs to find a movement of money we asked for. */
export interface OperationRef {
  operationId: string;
  kind: OnlineTransactionKind;
  /** Of a refund: some providers list refunds by the payment only. */
  paymentUid: string | null;
}
