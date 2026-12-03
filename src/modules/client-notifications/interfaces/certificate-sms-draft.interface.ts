import { SmsProviderKind } from '@prisma/client';
import { CertificateSmsValues } from './certificate-sms-values.interface.js';
import { QueueCertificateSmsInput } from './queue-certificate-sms-input.interface.js';

/** Everything an SMS about a certificate is built from. */
export interface CertificateSmsDraft {
  input: QueueCertificateSmsInput;
  template: string;
  /** Brand name. */
  salon: string;
  values: CertificateSmsValues;
  provider: SmsProviderKind;
  sender: string | null;
  sendAt: Date;
}
