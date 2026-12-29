import { ChargeCardCommand } from './charge-card-command.interface.js';
import { OperationResult } from './operation-result.type.js';

/** Of providers that keep cards for later charges. */
export interface SavedCards {
  /** Never throws: no answer is UNKNOWN. */
  charge(command: ChargeCardCommand): Promise<OperationResult>;
  /** Absent: the provider has no such call, we only forget the card. */
  revoke?(savedCardRef: string): Promise<void>;
}
