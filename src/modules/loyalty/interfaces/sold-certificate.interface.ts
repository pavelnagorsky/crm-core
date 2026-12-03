/** The certificate a CERTIFICATE order line sold, as the sale shows it. */
export interface SoldCertificate {
  id: string;
  /** Displayed code: K7M-4QX2. */
  code: string;
  serialNumber: number;
  publicUrl: string;
  /** Last valid day "YYYY-MM-DD". */
  validUntil: string;
}
