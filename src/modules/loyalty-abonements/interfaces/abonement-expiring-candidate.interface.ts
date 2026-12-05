/** An abonement whose client hears its term ends soon, with its free visits. */
export interface AbonementExpiringCandidate {
  accountId: string;
  visits: number;
  validUntil: string;
}
