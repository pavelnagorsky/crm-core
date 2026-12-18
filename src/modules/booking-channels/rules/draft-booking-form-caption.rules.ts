import { LocationFeature } from '@prisma/client';
import { TermForms } from '../../location/terms/interfaces/term-forms.interface.js';

/**
 * The caption of a draft booking form, the same as the default of the page studio: with people it names their
 * word («Выберите услугу, тренера и удобное время»), a location of resources only asks for a service and a time.
 */
export function draftBookingFormCaption(
  features: readonly LocationFeature[],
  person: TermForms,
): string {
  return features.includes(LocationFeature.PEOPLE)
    ? `Выберите услугу, ${person.acc} и удобное время`
    : 'Выберите услугу и удобное время';
}
