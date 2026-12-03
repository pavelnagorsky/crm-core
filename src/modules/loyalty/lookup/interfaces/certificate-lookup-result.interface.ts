import { CertificateUnusableReason } from '../../enums/certificate-unusable-reason.enum.js';
import { CertificateBriefView } from '../../interfaces/certificate-brief-view.interface.js';

export interface CertificateLookupResult {
  certificate: CertificateBriefView;
  unusableReason: CertificateUnusableReason | null;
  maxAmount: string;
  linkOnPayment: boolean;
  linkedToOtherClient: boolean;
}
