import { HttpStatus } from '@nestjs/common';
import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';

/** Why an account cannot pay: the error to throw with its responseValue. */
export interface RedeemIneligibility {
  error: ErrorCodeEntry;
  status: HttpStatus;
  responseValue: Record<string, string | number>;
}
