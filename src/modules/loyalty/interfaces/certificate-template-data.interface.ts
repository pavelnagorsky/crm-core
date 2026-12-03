import { Prisma } from '@prisma/client';
import { CertificateAmountType } from '../enums/certificate-amount-type.enum.js';
import { CertificateValidityUnit } from '../enums/certificate-validity-unit.enum.js';

/** A checked template, ready to save: amounts of the other amount type are null. */
export interface CertificateTemplateData {
  name: string;
  amountType: CertificateAmountType;
  amount: Prisma.Decimal | null;
  minAmount: Prisma.Decimal | null;
  maxAmount: Prisma.Decimal | null;
  validityValue: number;
  validityUnit: CertificateValidityUnit;
  forServices: boolean;
  forProducts: boolean;
  allLocations: boolean;
  /** Distinct; empty with allLocations. */
  locationIds: string[];
  terms: string;
  onSale: boolean;
}
