import { Prisma } from '@prisma/client';
import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../audit/enums/audit-entity.enum.js';
import { CertificateRedeemed } from './events/loyalty.events.js';
import { LoyaltyFacade } from './loyalty.facade.js';

const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.OWNER };
const tx = {} as Prisma.TransactionClient;

function facade(publish: ReturnType<typeof vi.fn>) {
  const none = {} as never;
  return new LoyaltyFacade(
    none,
    none,
    none,
    none,
    none,
    none,
    none,
    { get: () => ({ domain: 'https://klendo.by' }) } as never,
    { publish } as never,
    none,
    none,
  );
}

describe('LoyaltyFacade.publishRedeemed', () => {
  it('publishes CertificateRedeemed in the payment transaction, amount as a decimal string', async () => {
    const publish = vi.fn().mockResolvedValue('e1');
    await facade(publish).publishRedeemed(tx, {
      accountId: 'a1',
      amount: new Prisma.Decimal('15'),
      locationId: 'l1',
      paymentOperationId: 'op1',
      actor,
    });
    expect(publish).toHaveBeenCalledWith(tx, CertificateRedeemed, {
      locationId: 'l1',
      actor,
      subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: 'a1' },
      data: { accountId: 'a1', amount: '15.00', paymentOperationId: 'op1' },
    });
  });

  it('takes an amount given as a string too', async () => {
    const publish = vi.fn().mockResolvedValue('e1');
    await facade(publish).publishRedeemed(tx, {
      accountId: 'a1',
      amount: '7.5',
      locationId: 'l1',
      paymentOperationId: 'op1',
      actor,
    });
    expect(publish.mock.calls[0][2].data.amount).toBe('7.50');
  });
});
