import { ChargeCardCommand } from './charge-card-command.interface.js';
import { OperationResult } from './operation-result.type.js';

/** Of providers that keep cards for later charges. */
export interface SavedCards {
  /** No answer is UNKNOWN, never an exception. Rejects only a broken command, before anything is sent. */
  charge(command: ChargeCardCommand): Promise<OperationResult>;
}
