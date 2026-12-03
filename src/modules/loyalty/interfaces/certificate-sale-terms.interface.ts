import { Prisma } from '@prisma/client';
import { CertificateValidityUnit } from '../enums/certificate-validity-unit.enum.js';

/**
 * A template resolved for a sale at a location: everything the certificate copies from it.
 * Editing the template later does not change a sold certificate.
 */
export interface CertificateSaleTerms {
  templateId: string;
  name: string;
  /** The nominal: the template amount (FIXED) or the chosen one (RANGE). */
  amount: Prisma.Decimal;
  validityValue: number;
  validityUnit: CertificateValidityUnit;
  forServices: boolean;
  forProducts: boolean;
  allLocations: boolean;
  /** Active locations of the template; empty with allLocations. */
  locationIds: string[];
  terms: string;
}
