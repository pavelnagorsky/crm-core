import { LocationFeature } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { PERSON_TERM_FORMS } from '../../location/terms/constants/term-forms.constants.js';
import { draftBookingFormCaption } from './draft-booking-form-caption.rules.js';

describe('draftBookingFormCaption', () => {
  it('names the word for people', () => {
    expect(
      draftBookingFormCaption([LocationFeature.PEOPLE], PERSON_TERM_FORMS.TRAINER),
    ).toBe('Выберите услугу, тренера и удобное время');
  });

  it('a location of resources only asks for a service and a time', () => {
    expect(
      draftBookingFormCaption([LocationFeature.RESOURCES], PERSON_TERM_FORMS.MASTER),
    ).toBe('Выберите услугу и удобное время');
  });
});
