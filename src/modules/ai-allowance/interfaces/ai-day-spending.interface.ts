import { AiFeature } from '@prisma/client';

/** What a feature cost today and its ceiling, US dollars. */
export interface AiDaySpending {
  feature: AiFeature;
  cost: number;
  limit: number;
  /** Where brands that have not paid stop, and where everybody does: shares of the limit. */
  unpaidShare: number;
  paidShare: number;
}
