import { PlatformFeature } from '@prisma/client';

export interface FeatureUse {
  feature: PlatformFeature;
  uses: number;
}
