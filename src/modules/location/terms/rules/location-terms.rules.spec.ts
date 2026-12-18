import { BusinessType, PersonTerm, ResourceTerm } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { BUSINESS_TYPES } from '../../constants/business-types.constants.js';
import { PERSON_TERM_FORMS, RESOURCE_TERM_FORMS } from '../constants/term-forms.constants.js';
import { TermGender } from '../enums/term-gender.enum.js';
import { TermForms } from '../interfaces/term-forms.interface.js';
import { capitalizeTerm, locationTerms, pluralizeTerm } from './location-terms.rules.js';

const ANY_BY_GENDER: Record<TermGender, string> = {
  [TermGender.M]: 'Любой',
  [TermGender.F]: 'Любая',
  [TermGender.N]: 'Любое',
};
const NO_FREE_BY_GENDER: Record<TermGender, string> = {
  [TermGender.M]: 'Нет свободного',
  [TermGender.F]: 'Нет свободной',
  [TermGender.N]: 'Нет свободного',
};

const ALL: [string, TermForms][] = [
  ...Object.entries(PERSON_TERM_FORMS),
  ...Object.entries(RESOURCE_TERM_FORMS),
];

describe('term forms', () => {
  it('covers every value of both enums', () => {
    expect(Object.keys(PERSON_TERM_FORMS).sort()).toEqual(Object.values(PersonTerm).sort());
    expect(Object.keys(RESOURCE_TERM_FORMS).sort()).toEqual(Object.values(ResourceTerm).sort());
    expect(ALL).toHaveLength(20);
  });

  it.each(ALL)('%s: every form is filled, lowercase, phrases agree with the gender', (_, forms) => {
    for (const key of ['nom', 'acc', 'gen', 'plural', 'accPlural', 'pluralGen'] as const) {
      expect(forms[key]).toMatch(/^[а-яё]+$/);
    }
    expect(forms.any).toBe(`${ANY_BY_GENDER[forms.gender]} ${forms.nom}`);
    expect(forms.noFree).toBe(`${NO_FREE_BY_GENDER[forms.gender]} ${forms.gen}`);
  });

  it('people are animate, resources are not', () => {
    for (const forms of Object.values(PERSON_TERM_FORMS)) {
      expect(forms.acc).toBe(forms.gen);
      expect(forms.accPlural).toBe(forms.pluralGen);
    }
    for (const forms of Object.values(RESOURCE_TERM_FORMS)) {
      expect(forms.accPlural).toBe(forms.plural);
      if (forms.gender !== TermGender.F) expect(forms.acc).toBe(forms.nom);
    }
  });

  it('phrases of all 20 words', () => {
    const phrases = ALL.map(([code, forms]) =>
      [
        code,
        `Выберите ${forms.acc}`,
        `Наши ${forms.plural}`,
        `Подобрать ${forms.accPlural}`,
        ...[1, 2, 5, 11, 21, 22, 111, 112, 121].map((n) => `${n} ${pluralizeTerm(n, forms)}`),
      ].join(' | '),
    );
    expect(phrases).toMatchSnapshot();
  });
});

describe('pluralizeTerm', () => {
  const table = RESOURCE_TERM_FORMS.TABLE;
  it.each([
    [1, 'стол'],
    [2, 'стола'],
    [4, 'стола'],
    [5, 'столов'],
    [11, 'столов'],
    [14, 'столов'],
    [21, 'стол'],
    [22, 'стола'],
    [111, 'столов'],
    [112, 'столов'],
    [121, 'стол'],
    [0, 'столов'],
  ])('%i %s', (count, word) => {
    expect(pluralizeTerm(count, table)).toBe(word);
  });
});

describe('locationTerms', () => {
  it('takes the words of the business type', () => {
    const terms = locationTerms({
      businessType: BusinessType.BILLIARDS,
      personTerm: null,
      resourceTerm: null,
    });
    expect(terms.person.nom).toBe('тренер');
    expect(terms.resource.nom).toBe('стол');
  });

  it('own choice wins over the business type', () => {
    const terms = locationTerms({
      businessType: BusinessType.BILLIARDS,
      personTerm: PersonTerm.INSTRUCTOR,
      resourceTerm: ResourceTerm.SEAT,
    });
    expect(terms.person.nom).toBe('инструктор');
    expect(terms.resource.any).toBe('Любое место');
  });

  it('master and cabinet without a business type', () => {
    const terms = locationTerms({ businessType: null, personTerm: null, resourceTerm: null });
    expect(terms.person.nom).toBe('мастер');
    expect(terms.resource.nom).toBe('кабинет');
  });

  it('every business type has words', () => {
    for (const entry of BUSINESS_TYPES) {
      expect(PERSON_TERM_FORMS[entry.terms.person]).toBeDefined();
      expect(RESOURCE_TERM_FORMS[entry.terms.resource]).toBeDefined();
    }
  });

  it('capitalizes', () => {
    expect(capitalizeTerm('стол')).toBe('Стол');
  });
});
