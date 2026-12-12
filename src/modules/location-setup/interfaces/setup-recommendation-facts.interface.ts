import { SetupRecommendation } from '../enums/setup-recommendation.enum.js';

/** Done facts of the recommendations; a missing key is not shown to the reader. */
export type SetupRecommendationFacts = Partial<
  Record<SetupRecommendation, boolean>
>;
