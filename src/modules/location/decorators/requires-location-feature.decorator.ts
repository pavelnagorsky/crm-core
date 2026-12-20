import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { LocationFeature } from '@prisma/client';
import {
  LOCATION_FEATURE_KEY,
  LocationFeatureGuard,
} from '../guards/location-feature.guard.js';

/**
 * The route works only in a location with the feature (docs/location-features-api.md). Write it
 * above `@Permissions`: guards run from the lower decorator up, so permissions are checked first.
 */
export function RequiresLocationFeature(feature: LocationFeature) {
  return applyDecorators(
    SetMetadata(LOCATION_FEATURE_KEY, feature),
    UseGuards(LocationFeatureGuard),
  );
}
