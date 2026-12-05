import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { OrderAbonementSaleService } from './order-abonement-sale.service.js';
import { OrderCreationService } from './order-creation.service.js';
import { OrderPricingPreviewService } from './order-pricing-preview.service.js';
import { OrderProductTransitionService } from './order-product-transition.service.js';
import { OrderStatus } from '@prisma/client';

// The checks below run before any collaborator is touched, so none is needed.
const none = undefined as never;

describe('abonement sale validation', () => {
  const abonementSales = new OrderAbonementSaleService(none, none, none);
  const creation = new OrderCreationService(
    none,
    none,
    none,
    none,
    none,
    none,
    none,
    none,
    abonementSales,
  );
  const actor = { id: 'u', name: 'U', role: AuditActorRole.STAFF };

  it('refuses an abonement in a sale that is not confirmed at once', async () => {
    await expect(
      creation.create(
        'loc-1',
        { items: [], clientId: 'c', abonements: [{ templateId: 't' }] },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'ABONEMENT_SALE_REQUIRES_CONFIRM' });
  });

  it('refuses an abonement in a sale without a client', async () => {
    await expect(
      creation.create(
        'loc-1',
        {
          items: [],
          confirmImmediately: true,
          abonements: [{ templateId: 't' }],
        },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'ABONEMENT_REQUIRES_CLIENT' });
  });

  it.each([{ orderId: 'o-1' }, { bookingId: 'b-1' }])(
    'refuses an abonement in the pricing of a visit or an edited order: %j',
    async (target) => {
      const drafts = { validateItems: vi.fn() };
      const preview = new OrderPricingPreviewService(
        none,
        none,
        none,
        drafts as never,
        none,
        none,
        none,
        none,
        abonementSales,
      );
      await expect(
        preview.preview(
          'loc-1',
          { items: [], abonements: [{ templateId: 't' }], ...target },
          false,
          none,
        ),
      ).rejects.toMatchObject({ errorCode: 'ABONEMENT_NOT_IN_VISIT' });
    },
  );
});

describe('void of a sale with abonements', () => {
  const actor = { id: 'u', name: 'U', role: AuditActorRole.STAFF };
  const tx = { orderItem: { updateMany: vi.fn() }, order: { update: vi.fn() } };

  function setup(items: Array<{ id: string; type: string }>) {
    const order = { id: 'order-1', status: OrderStatus.ACTIVE, items };
    const calls: string[] = [];
    const persistence = {
      inTransaction: (fn: (t: unknown) => unknown) => fn(tx),
      lockOrder: vi.fn(),
      findInTransaction: vi.fn().mockResolvedValue(order),
    };
    const loyalty = {
      soldAbonements: vi.fn().mockResolvedValue(
        new Map([
          ['item-b', { id: 'acc-b', serialNumber: 2, name: 'B' }],
          ['item-a', { id: 'acc-a', serialNumber: 1, name: 'A' }],
        ]),
      ),
      voidForSale: vi.fn().mockImplementation(() => {
        calls.push('voidForSale');
        return Promise.resolve([]);
      }),
    };
    const releases = {
      release: vi.fn().mockImplementation((_: unknown, id: string) => {
        calls.push(`release:${id}`);
        return Promise.resolve([]);
      }),
    };
    const earnings = {
      reverseForProductOrder: vi.fn(),
      reverseForLoyaltyOrder: vi.fn().mockImplementation(() => {
        calls.push('reverseForLoyaltyOrder');
        return Promise.resolve();
      }),
    };
    const service = new OrderProductTransitionService(
      none,
      none,
      { reverseSale: vi.fn() } as never,
      none,
      earnings as never,
      persistence as never,
      { assertNothingPaid: vi.fn() } as never,
      none,
      loyalty as never,
      { record: vi.fn() } as never,
      releases as never,
    );
    return { service, loyalty, releases, earnings, calls, persistence };
  }

  beforeEach(() => {
    tx.order.update.mockReset();
    tx.orderItem.updateMany.mockReset();
    tx.order.update.mockResolvedValue({
      totalAmount: { toFixed: () => '800.00' },
      currency: 'BYN',
      voidReason: 'oops',
    });
  });

  it('releases the future bookings, voids the untouched abonements and reverses the commission', async () => {
    const { service, loyalty, releases, earnings, calls } = setup([
      { id: 'item-a', type: 'ABONEMENT' },
      { id: 'item-b', type: 'ABONEMENT' },
      { id: 'item-p', type: 'PRODUCT' },
    ]);
    await service.void('loc-1', 'order-1', 'oops', actor);
    expect(loyalty.soldAbonements).toHaveBeenCalledWith(['item-a', 'item-b']);
    expect(releases.release).toHaveBeenCalledTimes(2);
    expect(calls).toEqual([
      'release:acc-a',
      'release:acc-b',
      'voidForSale',
      'reverseForLoyaltyOrder',
    ]);
    expect(loyalty.voidForSale).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ orderId: 'order-1', reason: 'oops' }),
    );
    expect(earnings.reverseForLoyaltyOrder).toHaveBeenCalledWith(
      'loc-1',
      'order-1',
      'oops',
      actor,
      tx,
    );
  });

  it('fails with ABONEMENT_ALREADY_USED and changes nothing else when an abonement has visits', async () => {
    const { service, loyalty, earnings } = setup([
      { id: 'item-a', type: 'ABONEMENT' },
    ]);
    const error = Object.assign(new Error('used'), {
      errorCode: 'ABONEMENT_ALREADY_USED',
      payload: { accountIds: ['acc-a'] },
    });
    loyalty.voidForSale.mockRejectedValue(error);
    await expect(service.void('loc-1', 'order-1', 'oops', actor)).rejects.toBe(
      error,
    );
    expect(earnings.reverseForLoyaltyOrder).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it('does not touch bookings in a sale without abonements', async () => {
    const { service, loyalty, releases } = setup([
      { id: 'item-p', type: 'PRODUCT' },
    ]);
    await service.void('loc-1', 'order-1', 'oops', actor);
    expect(loyalty.soldAbonements).not.toHaveBeenCalled();
    expect(releases.release).not.toHaveBeenCalled();
  });
});
