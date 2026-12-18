import type { PersonTerm, ResourceTerm } from '@prisma/client';

/** Default words of a business type; a location may pick its own. */
export interface BusinessTypeTerms {
  person: PersonTerm;
  resource: ResourceTerm;
}
