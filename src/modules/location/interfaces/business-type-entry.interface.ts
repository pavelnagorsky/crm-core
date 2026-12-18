import type { BusinessType, LocationFeature } from '@prisma/client';
import type { BusinessTypeTerms } from '../terms/interfaces/business-type-terms.interface.js';
import type { StarterCategoryTemplate } from '../starter-catalog/interfaces/starter-category-template.interface.js';

/** One business type of the registry: everything that depends on it lives here (docs/location-features-api.md). */
export interface BusinessTypeEntry {
  /** Never changes: locations, audit and analytics refer to it. */
  code: BusinessType;
  /** Shown in the location form. */
  label: string;
  /** The guest-facing name of the place («Массажный кабинет»); null: not shown. */
  venueLabel: string | null;
  /** Default words for people and resources; a location may pick its own. */
  terms: BusinessTypeTerms;
  /** Feature preset of a new location. */
  features: readonly LocationFeature[];
  /** schema.org type of the booking page. */
  schemaOrgType: string;
  /** Starter categories and services of a new brand; empty: none. */
  starterCatalog: readonly StarterCategoryTemplate[];
}
