import { HttpStatus } from '@nestjs/common';
import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';

/** Why a certificate cannot pay: the error to throw with its responseValue. */
export interface CertificateIneligibility {
  error: ErrorCodeEntry;
  status: HttpStatus;
  responseValue: Record<string, string>;
}
