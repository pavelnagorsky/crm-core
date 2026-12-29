import {
  PaymentSource,
  ProviderOperationState,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { PaymentNextActionType } from '../../enums/payment-next-action-type.enum.js';
import { minsk, pendingPayment } from '../../testing/payment.fixtures.js';
import { PaymentNextActionService } from './payment-next-action.service.js';

const online = pendingPayment({ source: PaymentSource.ONLINE });
const expiresAt = new Date(Date.now() + 60_000);
const page = {
  state: ProviderOperationState.OPEN as ProviderOperationState,
  authorizedAt: null as Date | null,
  expiresAt,
  pageAction: { type: 'REDIRECT', url: 'https://pay.test/1' } as object,
};

function setup(own: Partial<typeof page> = {}) {
  return new PaymentNextActionService({
    pageOf: async () => ({ ...page, ...own }),
  } as never);
}

describe('PaymentNextActionService', () => {
  it('tells what to pay by an open request for a manager', async () => {
    expect(await setup().forPayment(pendingPayment())).toEqual({
      type: PaymentNextActionType.INSTRUCTIONS,
      reference: 'KL-000042',
      amount: '29.00',
      currency: 'BYN',
      expiresAt: minsk('2026-12-04'),
    });
  });

  it.each([
    { type: 'REDIRECT', url: 'https://pay.test/1' },
    { type: 'FORM_POST', url: 'https://pay.test', fields: { ref: '1' } },
  ])('leads to the page of a provider: %o', async (pageAction) => {
    expect(await setup({ pageAction }).forPayment(online)).toEqual({
      ...pageAction,
      expiresAt,
    });
  });

  it.each([
    ['the money is moving', { authorizedAt: new Date() }],
    ['the time is over', { expiresAt: new Date(Date.now() - 1) }],
    ['the page is not open yet', { state: ProviderOperationState.CREATED }],
  ])('offers no page when %s', async (_, own) => {
    expect(await setup(own).forPayment(online)).toEqual({
      type: PaymentNextActionType.NONE,
    });
  });

  it('asks for nothing after the end', async () => {
    const paid = pendingPayment({ status: SubscriptionPaymentStatus.PAID });
    expect(await setup().forPayment(paid)).toEqual({
      type: PaymentNextActionType.NONE,
    });
  });
});
