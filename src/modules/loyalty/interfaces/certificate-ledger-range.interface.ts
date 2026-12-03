/** One location and a half-open period of the journal (`occurredAt`). */
export interface CertificateLedgerRange {
  locationId: string;
  /** Inclusive UTC start. */
  from: Date;
  /** Exclusive UTC end. */
  to: Date;
}
