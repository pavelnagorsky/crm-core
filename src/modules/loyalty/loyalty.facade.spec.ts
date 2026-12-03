import { Prisma } from '@prisma/client';
import { LOYALTY_CERTIFICATE_REDEEMED_EVENT } from './constants/loyalty-events.constants.js';
import { LoyaltyFacade } from './loyalty.facade.js';

function facade(emit: ReturnType<typeof vi.fn>) {
  const none = {} as never;
  return new LoyaltyFacade(
    none,
    none,
    none,
    none,
    none,
    none,
    { get: () => ({ domain: 'https://klendo.by' }) } as never,
    { emit } as never,
  );
}

describe('LoyaltyFacade.notifyRedeemed', () => {
  it('emits loyalty.certificate.redeemed with the amount as a decimal string', () => {
    const emit = vi.fn();
    facade(emit).notifyRedeemed({
      accountId: 'a1',
      amount: new Prisma.Decimal('15'),
      locationId: 'l1',
      paymentOperationId: 'op1',
    });
    expect(LOYALTY_CERTIFICATE_REDEEMED_EVENT).toBe('loyalty.certificate.redeemed');
    expect(emit).toHaveBeenCalledWith('loyalty.certificate.redeemed', {
      accountId: 'a1',
      amount: '15.00',
      locationId: 'l1',
      paymentOperationId: 'op1',
    });
  });

  it('takes an amount given as a string too', () => {
    const emit = vi.fn();
    facade(emit).notifyRedeemed({
      accountId: 'a1',
      amount: '7.5',
      locationId: 'l1',
      paymentOperationId: 'op1',
    });
    expect(emit.mock.calls[0][1].amount).toBe('7.50');
  });
});
