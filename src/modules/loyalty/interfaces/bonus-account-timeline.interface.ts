/**
 * A bonus account with the columns its days are counted from (docs/loyalty-stage2-api.md,
 * sections 4 and 9): balance, level, last activity and the notice marks. Days are `@db.Date`.
 */
export interface BonusAccountTimeline {
  id: string;
  brandId: string;
  clientId: string;
  /** Whole bonuses. */
  balance: number;
  levelId: string | null;
  levelReachedOn: Date | null;
  levelReviewOn: Date | null;
  lastActivityOn: Date | null;
  expiringNoticeFor: Date | null;
  levelNoticeFor: Date | null;
  createdAt: Date;
}
