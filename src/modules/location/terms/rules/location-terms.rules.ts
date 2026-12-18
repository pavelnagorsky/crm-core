import { BusinessType, PersonTerm, ResourceTerm } from '@prisma/client';
import { businessTypeEntry } from '../../rules/business-type.rules.js';
import { PERSON_TERM_FORMS, RESOURCE_TERM_FORMS } from '../constants/term-forms.constants.js';
import { BusinessTypeTerms } from '../interfaces/business-type-terms.interface.js';
import { LocationTerms } from '../interfaces/location-terms.interface.js';
import { TermForms } from '../interfaces/term-forms.interface.js';

/** Words of a location without a business type. */
export const DEFAULT_TERMS: BusinessTypeTerms = {
  person: PersonTerm.MASTER,
  resource: ResourceTerm.CABINET,
};

interface TermsSource {
  businessType: BusinessType | null;
  personTerm: PersonTerm | null;
  resourceTerm: ResourceTerm | null;
}

/** The words a location uses: its own choice, else the one of its business type. */
export function locationTerms(location: TermsSource): LocationTerms {
  const preset = businessTypeEntry(location.businessType)?.terms ?? DEFAULT_TERMS;
  return {
    person: PERSON_TERM_FORMS[location.personTerm ?? preset.person],
    resource: RESOURCE_TERM_FORMS[location.resourceTerm ?? preset.resource],
  };
}

/** «1 стол», «2 стола», «5 столов», «11 столов», «21 стол». */
export function pluralizeTerm(count: number, forms: TermForms): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return forms.pluralGen;
  if (mod10 === 1) return forms.nom;
  if (mod10 >= 2 && mod10 <= 4) return forms.gen;
  return forms.pluralGen;
}

/** The word with a capital letter: «Стол», «Мастер». */
export function capitalizeTerm(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
