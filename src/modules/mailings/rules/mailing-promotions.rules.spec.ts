import {
  birthdayPreselection,
  endedPromotionChoices,
  livePromotionSets,
  promotionChoicesValid,
  promotionForLocation,
} from './mailing-promotions.rules.js';

const live = livePromotionSets([
  { id: 'p1', locationId: 'l1' },
  { id: 'p2', locationId: 'l1' },
  { id: 'p3', locationId: 'l2' },
]);

describe('promotion choices', () => {
  it('groups live promotions by location', () => {
    expect(live).toEqual(
      new Map([
        ['l1', new Set(['p1', 'p2'])],
        ['l2', new Set(['p3'])],
      ]),
    );
  });

  it('accepts one live promotion per location', () => {
    expect(
      promotionChoicesValid(
        [
          { locationId: 'l1', priceRuleId: 'p2' },
          { locationId: 'l2', priceRuleId: 'p3' },
        ],
        live,
      ),
    ).toBe(true);
    expect(promotionChoicesValid([], live)).toBe(true);
  });

  it('rejects two choices for a location, a dead promotion or another location', () => {
    expect(
      promotionChoicesValid(
        [
          { locationId: 'l1', priceRuleId: 'p1' },
          { locationId: 'l1', priceRuleId: 'p2' },
        ],
        live,
      ),
    ).toBe(false);
    expect(promotionChoicesValid([{ locationId: 'l1', priceRuleId: 'gone' }], live)).toBe(false);
    expect(promotionChoicesValid([{ locationId: 'l2', priceRuleId: 'p1' }], live)).toBe(false);
    expect(promotionChoicesValid([{ locationId: 'l9', priceRuleId: 'p1' }], live)).toBe(false);
  });

  it('puts the live choice of the location on a link', () => {
    const choices = [
      { locationId: 'l1', priceRuleId: 'p1' },
      { locationId: 'l2', priceRuleId: 'dead' },
    ];
    expect(promotionForLocation(choices, 'l1', live)).toBe('p1');
    expect(promotionForLocation(choices, 'l2', live)).toBeNull();
    expect(promotionForLocation(choices, 'l3', live)).toBeNull();
    expect(endedPromotionChoices(choices, live)).toEqual([
      { locationId: 'l2', priceRuleId: 'dead' },
    ]);
  });

  it('preselects the first birthday promotion of each location', () => {
    expect(
      birthdayPreselection([
        { id: 'a', locationId: 'l1', birthday: false },
        { id: 'b', locationId: 'l1', birthday: true },
        { id: 'c', locationId: 'l1', birthday: true },
        { id: 'd', locationId: 'l2', birthday: false },
      ]),
    ).toEqual([{ locationId: 'l1', priceRuleId: 'b' }]);
  });
});
