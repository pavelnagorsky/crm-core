import {
  AiAddonPaymentKind,
  BillingPeriod,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { pendingPayment } from '../testing/payment.fixtures.js';
import { paymentDescription } from './payment-description.js';

describe('paymentDescription', () => {
  const { PLAN, AI_CLIENT_BOOKING, OTHER } = SubscriptionPaymentPurpose;

  it.each<[string, Partial<SubscriptionPayment>]>([
    [
      'Klendo: тариф «Команда» на месяц. KL-000123',
      {
        purpose: PLAN,
        planName: 'Команда',
        billingPeriod: BillingPeriod.MONTH,
      },
    ],
    [
      'Klendo: ИИ для клиентов на год, диалогов в месяц: 500. KL-000123',
      {
        purpose: AI_CLIENT_BOOKING,
        billingPeriod: BillingPeriod.YEAR,
        addonKind: AiAddonPaymentKind.PERIOD,
        addonDialogs: 500,
      },
    ],
    [
      'Klendo: ИИ для клиентов, больше диалогов: 500 в месяц. KL-000123',
      {
        purpose: AI_CLIENT_BOOKING,
        billingPeriod: null,
        addonKind: AiAddonPaymentKind.UPGRADE,
        addonDialogs: 500,
      },
    ],
    [
      'Klendo: Перенос базы. KL-000123',
      { purpose: OTHER, billingPeriod: null, title: 'Перенос базы' },
    ],
  ])('%s', (text, payment) => {
    expect(
      paymentDescription(pendingPayment({ number: 123, ...payment })),
    ).toBe(text);
  });
});
