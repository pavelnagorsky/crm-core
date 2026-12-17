import { BusinessType, LocationFeature } from '@prisma/client';
import { BUSINESS_TYPES } from '../constants/business-types.constants.js';
import { BusinessTypeEntry } from '../interfaces/business-type-entry.interface.js';

const ENTRIES = new Map(BUSINESS_TYPES.map((entry) => [entry.code, entry]));

/** The registry entry of a business type; null when the type is not set. */
export function businessTypeEntry(
  code: BusinessType | null | undefined,
): BusinessTypeEntry | null {
  return code ? (ENTRIES.get(code) ?? null) : null;
}

/** Features of a new location: the preset of its business type, booking to people without one. */
export function presetFeatures(
  code: BusinessType | null | undefined,
): LocationFeature[] {
  return [...(businessTypeEntry(code)?.features ?? [LocationFeature.PEOPLE])];
}
