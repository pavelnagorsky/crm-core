/** Which messages the journal of the admin panel reads. */
export interface SmsJournalScope {
  from: Date;
  /** Included. */
  to: Date;
  /** Null: no search. Otherwise the phone ends with one of `phoneEnds` or the business is one of `brandIds`. */
  match: { phoneEnds: string[]; brandIds: string[] } | null;
}
