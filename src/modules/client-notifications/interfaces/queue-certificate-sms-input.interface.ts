import { CertificateSmsValues } from './certificate-sms-values.interface.js';
import { SmsCertificateKind } from './sms-certificate-kind.interface.js';

/** An SMS about a certificate to queue from a location. */
export interface QueueCertificateSmsInput {
  kind: SmsCertificateKind;
  accountId: string;
  /** The location the SMS goes from: its connection, zone and brand name. */
  locationId: string;
  phone: string;
  clientName: string | null;
  values: CertificateSmsValues;
}
