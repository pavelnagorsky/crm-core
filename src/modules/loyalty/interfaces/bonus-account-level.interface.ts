/** The level columns of a bonus account (docs/loyalty-stage2-api.md, section 4); days are `@db.Date`. */
export interface BonusAccountLevel {
  accountId: string;
  clientId: string;
  /** Null - the first level of the program. */
  levelId: string | null;
  levelReachedOn: Date | null;
  levelReviewOn: Date | null;
}
