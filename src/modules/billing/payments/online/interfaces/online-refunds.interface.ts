import { OperationResult } from './operation-result.type.js';
import { RefundCommand } from './refund-command.interface.js';

export interface OnlineRefunds {
  /** Part of a payment may be returned, several times. */
  readonly partial: boolean;
  /** No answer is UNKNOWN, never an exception. Rejects only a broken command, before anything is sent. */
  start(command: RefundCommand): Promise<OperationResult>;
}
