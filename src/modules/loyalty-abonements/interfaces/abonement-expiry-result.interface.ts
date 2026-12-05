/** What one run of the abonement job did. */
export interface AbonementExpiryResult {
  started: number;
  expired: number;
  reminded: number;
}
