import { readChoices } from './offer-choices.js';

const input = { text: 'К кому?', choices: ['Ольга'], clarifies: true };

describe('readChoices', () => {
  it('reads the question with its buttons', () => {
    expect(readChoices(input)).toEqual({ answer: input });
  });

  it.each([
    ['the same buttons', ['Анна', 'Анна'], 'отличаться'],
    ['a long button', ['д'.repeat(41)], 'не длиннее 40'],
    ['too many', ['1', '2', '3', '4', '5', '6', '7'], 'не больше 6'],
  ])('tells the model about %s, not the person', (_, choices, words) => {
    expect(readChoices({ ...input, choices })).toEqual({
      mistake: expect.stringContaining(words) as string,
    });
  });

  it.each([undefined, {}, { ...input, text: ' ' }, { ...input, choices: [] }])(
    'refuses a wrong input %#',
    (wrong) => {
      expect(readChoices(wrong)).toHaveProperty('mistake');
    },
  );
});
