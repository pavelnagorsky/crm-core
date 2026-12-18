import { BusinessType, PersonTerm, ResourceTerm } from '@prisma/client';

/** The fields of a location its words come from. */
export interface TermsSource {
  businessType: BusinessType | null;
  personTerm: PersonTerm | null;
  resourceTerm: ResourceTerm | null;
}
