import { AiFeature } from '@prisma/client';

/** Everything about the AI is counted for a feature of a business. */
export interface AiScope<F extends AiFeature = AiFeature> {
  brandId: string;
  feature: F;
}
