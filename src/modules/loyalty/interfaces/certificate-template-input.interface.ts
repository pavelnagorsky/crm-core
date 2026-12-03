import { CertificateAmountType } from '../enums/certificate-amount-type.enum.js';
import { CertificateValidityUnit } from '../enums/certificate-validity-unit.enum.js';

/** A template as the cabinet sends it (SaveCertificateTemplateDto). */
export interface CertificateTemplateInput {
  name: string;
  amountType: CertificateAmountType;
  amount?: string | null;
  minAmount?: string | null;
  maxAmount?: string | null;
  validityValue: number;
  validityUnit: CertificateValidityUnit;
  forServices: boolean;
  forProducts: boolean;
  allLocations: boolean;
  locationIds?: string[] | null;
  terms: string;
  onSale: boolean;
}
