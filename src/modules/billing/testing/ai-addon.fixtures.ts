import { AiAddon, AiFeature, BillingPeriod, Prisma } from '@prisma/client';
import { AiAddonMonth } from '../interfaces/ai-addon-month.interface.js';
import { AiAddonTerms } from '../interfaces/ai-addon-terms.interface.js';
import { AiPackWithPrices } from '../interfaces/ai-pack-with-prices.interface.js';
import { billingSettings } from './owner-billing.fixtures.js';
import { minsk, paidSubscription } from './payment.fixtures.js';

export function aiAddon(overrides: Partial<AiAddon> = {}): AiAddon {
  return {
    brandId: 'brand-1',
    feature: AiFeature.CLIENT_BOOKING,
    trialStartedAt: null,
    trialEndsAt: null,
    trialUserId: null,
    customDialogs: null,
    customPrice: null,
    disabledAt: null,
    createdAt: minsk('2026-12-01'),
    updatedAt: minsk('2026-12-01'),
    ...overrides,
  };
}

/** A month paid by the month, days of Minsk: `aiMonth('2027-01-10', '2027-02-10')`. */
export function aiMonth(
  startsOn: string,
  endsOn: string,
  { period = BillingPeriod.MONTH as BillingPeriod, ...rest } = {} as Partial<
    AiAddonMonth & { period: BillingPeriod }
  >,
): AiAddonMonth {
  return {
    id: `month-${startsOn}`,
    brandId: 'brand-1',
    feature: AiFeature.CLIENT_BOOKING,
    startsAt: minsk(startsOn),
    endsAt: minsk(endsOn),
    dialogs: 150,
    extra: 0,
    giftedDays: 0,
    monthlyPrice: new Prisma.Decimal('29.00'),
    paymentId: 'pay-1',
    payment: { billingPeriod: period },
    ...rest,
  };
}

/** The plan is paid for years ahead, grace days are 3. */
export function aiTerms(overrides: Partial<AiAddonTerms> = {}): AiAddonTerms {
  return {
    subscription: paidSubscription({ accessEndsAt: minsk('2030-01-01') }),
    settings: { ...billingSettings(), graceDays: 3 },
    isClosed: false,
    addon: null,
    months: [],
    ...overrides,
  };
}

function pack(
  dialogs: number,
  month: string,
  year: string,
  active = true,
): AiPackWithPrices {
  const price = (billingPeriod: BillingPeriod, amount: string) => ({
    dialogs,
    countryCode: 'BY',
    billingPeriod,
    currency: 'BYN',
    amount: new Prisma.Decimal(amount),
  });
  return {
    dialogs,
    active,
    updatedAt: minsk('2026-12-01'),
    prices: [
      price(BillingPeriod.MONTH, month),
      price(BillingPeriod.YEAR, year),
    ],
  };
}

export const AI_PACKS = [pack(150, '29', '290'), pack(500, '69', '690')];
