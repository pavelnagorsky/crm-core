import { OperationResult } from './operation-result.type.js';
import { RefundCommand } from './refund-command.interface.js';

export interface OnlineRefunds {
  /** Part of a payment may be returned, several times. */
  readonly partial: boolean;
  /** Never throws: no answer is UNKNOWN. */
  start(command: RefundCommand): Promise<OperationResult>;
}
