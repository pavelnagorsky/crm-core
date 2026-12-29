import { PaymentSource, SubscriptionPaymentStatus } from '@prisma/client';
import { PaymentNextActionType } from '../../enums/payment-next-action-type.enum.js';
import { minsk, pendingPayment } from '../../testing/payment.fixtures.js';
import { PaymentNextActionService } from './payment-next-action.service.js';

describe('PaymentNextActionService', () => {
  const service = new PaymentNextActionService();

  it('tells what to pay by an open request for a manager', async () => {
    expect(await service.forPayment(pendingPayment())).toEqual({
      type: PaymentNextActionType.INSTRUCTIONS,
      reference: 'KL-000042',
      amount: '29.00',
      currency: 'BYN',
      expiresAt: minsk('2026-12-04'),
    });
  });

  it.each([
    { status: SubscriptionPaymentStatus.PAID },
    { source: PaymentSource.GIFT },
  ])('asks for nothing with %o', async (over) => {
    expect(await service.forPayment(pendingPayment(over))).toEqual({
      type: PaymentNextActionType.NONE,
    });
  });
});
