import { TermForms } from './term-forms.interface.js';

/** The words of one location: for people and for resources. */
export interface LocationTerms {
  person: TermForms;
  resource: TermForms;
}
