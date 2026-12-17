import { HttpStatus } from '@nestjs/common';
import { LocationFeature } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

const ORDER = Object.values(LocationFeature);

/**
 * The feature set as stored: every value once, in enum order. 400 LOCATION_FEATURES_INVALID unless booking to
 * people or renting places is on, and group classes come with booking to people (docs/location-features-api.md).
 */
export function validateFeatures(
  features: readonly LocationFeature[],
): LocationFeature[] {
  const set = new Set(features);
  const valid =
    (set.has(LocationFeature.PEOPLE) || set.has(LocationFeature.RESOURCES)) &&
    (!set.has(LocationFeature.GROUPS) || set.has(LocationFeature.PEOPLE));
  if (!valid)
    throw new AppException(
      ErrorCode.LOCATION_FEATURES_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  return ORDER.filter((feature) => set.has(feature));
}

/** Features switched off and on by a change, in enum order. */
export function featureChanges(
  before: readonly LocationFeature[],
  after: readonly LocationFeature[],
): { disabled: LocationFeature[]; enabled: LocationFeature[] } {
  return {
    disabled: ORDER.filter((f) => before.includes(f) && !after.includes(f)),
    enabled: ORDER.filter((f) => !before.includes(f) && after.includes(f)),
  };
}
