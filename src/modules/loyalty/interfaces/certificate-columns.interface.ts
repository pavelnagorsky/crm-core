/** Columns every certificate has (CHECK by type) but the shared account table keeps nullable. */
export interface CertificateColumns {
  validUntil: Date;
  forServices: boolean;
  forProducts: boolean;
  allLocations: boolean;
  terms: string;
}
