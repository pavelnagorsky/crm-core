import { SetupRecommendation } from '../enums/setup-recommendation.enum.js';

/** A dismissal row: `locationId` is null for a brand recommendation. */
export interface SetupDismissalKey {
  brandId: string;
  locationId: string | null;
  recommendation: SetupRecommendation;
}
