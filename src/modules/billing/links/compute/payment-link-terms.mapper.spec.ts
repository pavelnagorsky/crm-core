import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { PaymentLinkOffer } from '../interfaces/payment-link-offer.type.js';
import { PaymentLinkTermsMapper } from './payment-link-terms.mapper.js';

const price = {
  countryCode: 'BY',
  currency: 'BYN',
  amount: new Prisma.Decimal('45'),
};
const plan = {
  purpose: 'PLAN',
  plan: { id: 'p-1', name: 'Мастер' },
  billingPeriod: 'MONTH',
  price,
} as unknown as PaymentLinkOffer;
const ai = {
  purpose: 'AI_CLIENT_BOOKING',
  quote: { kind: 'PACK', dialogs: 150, billingPeriod: 'MONTH' },
  price,
} as unknown as PaymentLinkOffer;
const service: PaymentLinkOffer = {
  purpose: 'OTHER',
  title: 'Настройка',
  price,
};

describe('PaymentLinkTermsMapper', () => {
  it('remembers only what belongs to the purpose', () => {
    expect(PaymentLinkTermsMapper.of(plan)).toMatchObject({
      planId: 'p-1',
      billingPeriod: 'MONTH',
      addonDialogs: null,
      title: null,
    });
    expect(PaymentLinkTermsMapper.of(ai)).toMatchObject({
      planId: null,
      addonKind: 'PACK',
      addonDialogs: 150,
    });
    expect(PaymentLinkTermsMapper.of(service)).toMatchObject({
      billingPeriod: null,
      title: 'Настройка',
    });
  });

  it.each([plan, ai, service])('the same offer today: $purpose', (offer) => {
    const link = PaymentLinkTermsMapper.of(offer);
    expect(PaymentLinkTermsMapper.isSame(link, offer)).toBe(true);
  });

  it.each([
    ['the sum', { amount: new Prisma.Decimal('46') }],
    ['the currency', { currency: 'RUB' }],
    ['the plan', { planId: 'p-2' }],
    ['the period', { billingPeriod: 'YEAR' as const }],
  ])('%s has changed', (_, differs) => {
    const link = { ...PaymentLinkTermsMapper.of(plan), ...differs };
    expect(PaymentLinkTermsMapper.isSame(link, plan)).toBe(false);
  });

  it('the size of the pack has changed', () => {
    const link = { ...PaymentLinkTermsMapper.of(ai), addonDialogs: 500 };
    expect(PaymentLinkTermsMapper.isSame(link, ai)).toBe(false);
  });
});
