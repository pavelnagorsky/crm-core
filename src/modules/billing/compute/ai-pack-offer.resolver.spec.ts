import { Prisma } from '@prisma/client';
import { AI_PACKS, aiAddon, aiTerms } from '../testing/ai-addon.fixtures.js';
import { AiPackOfferResolver } from './ai-pack-offer.resolver.js';

const own = aiAddon({
  customDialogs: 2000,
  customPrice: new Prisma.Decimal('199'),
});
const price = (
  dialogs: number,
  period: 'MONTH' | 'YEAR',
  addon: typeof own | null = null,
  packs = AI_PACKS,
) => AiPackOfferResolver.priceOf(packs, aiTerms({ addon }), dialogs, period);

describe('AiPackOfferResolver.priceOf', () => {
  it('of a listed pack, by the month and by the year', () => {
    expect(price(150, 'MONTH')).toMatchObject({
      currency: 'BYN',
      isOwn: false,
    });
    expect(price(150, 'MONTH')?.amount.toFixed(2)).toBe('29.00');
    expect(price(150, 'YEAR')?.amount.toFixed(2)).toBe('290.00');
  });

  it('an own pack has no price of a year', () => {
    expect(price(2000, 'MONTH', own)?.isOwn).toBe(true);
    expect(price(2000, 'YEAR', own)).toBeNull();
  });

  it('nothing for an unknown pack and for one not on sale', () => {
    expect(price(300, 'MONTH')).toBeNull();
    const closed = AI_PACKS.map((pack) => ({ ...pack, active: false }));
    expect(price(150, 'MONTH', null, closed)).toBeNull();
  });
});
