import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { StaffStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { createBillingFacadeStub } from '../../billing/testing/billing-facade.stub.js';
import { RecordingPublisher } from '../../domain-events/testing/recording-publisher.js';
import { StaffUpdated } from '../events/staff.events.js';
import { StaffService } from './staff.service.js';
import { StaffSeatsService } from './staff-seats.service.js';

const ACTOR = { type: 'USER', userId: 'user-1' } as never;

function setup(level: { id: string; isDefault: boolean } | null = null) {
  const old = {
    id: 'staff-1',
    locationId: 'loc-1',
    status: StaffStatus.ACTIVE,
    name: 'Anna',
    priceLevelId: null as string | null,
    staffServices: [{ serviceId: 's1' }, { serviceId: 's2' }],
  };
  const tx = {
    priceLevel: { findFirst: vi.fn().mockResolvedValue(level) },
    staffService: {
      count: vi.fn().mockResolvedValue(1),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    staff: {
      update: vi
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ ...old, priceLevelId: data.priceLevelId }),
        ),
    },
  };
  const invalidate = vi.fn().mockResolvedValue(undefined);
  const events = new RecordingPublisher();
  const service = new StaffService(
    testDb({ $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) }),
    events.publisher,
    {} as never,
    {} as never,
    {} as never,
    { invalidate } as never,
    new StaffSeatsService(testDb(), createBillingFacadeStub()),
  );
  vi.spyOn(service, 'findWithServiceCountInLocation').mockResolvedValue(
    old as never,
  );
  return { service, tx, invalidate, events };
}

describe('StaffService.setServiceSetup', () => {
  it('saves services and level in one transaction with one event', async () => {
    const { service, tx, events, invalidate } = setup({
      id: 'lvl-1',
      isDefault: false,
    });
    await service.setServiceSetup(
      'loc-1',
      'staff-1',
      { priceLevelId: 'lvl-1', serviceIds: ['s2', 's3', 's3'] },
      ACTOR,
    );

    expect(tx.staffService.deleteMany).toHaveBeenCalledWith({
      where: { staffId: 'staff-1', serviceId: { notIn: ['s2', 's3'] } },
    });
    expect(tx.staff.update.mock.calls[0][0].data).toEqual({
      priceLevelId: 'lvl-1',
    });
    expect(events.published).toHaveLength(1);
    const event = events.expectPublished(StaffUpdated, { staffId: 'staff-1' });
    expect(event.tx).toBe(tx);
    expect(event.input.audit?.payload).toMatchObject({
      changes: expect.arrayContaining([
        { field: 'priceLevelId', from: expect.any(String), to: 'lvl-1' },
        {
          field: 'services',
          from: JSON.stringify(['s1', 's2']),
          to: JSON.stringify(['s2', 's3']),
        },
      ]),
    });
    expect(invalidate).toHaveBeenCalledWith(
      CacheDependency.staffDirectory('loc-1'),
    );
    expect(invalidate).toHaveBeenCalledWith(CacheDependency.pricing('loc-1'));
  });

  it('keeps the level when it is absent', async () => {
    const { service, tx } = setup();
    await service.setServiceSetup(
      'loc-1',
      'staff-1',
      { serviceIds: ['s1', 's2'] },
      ACTOR,
    );
    expect(tx.priceLevel.findFirst).not.toHaveBeenCalled();
    expect(tx.staff.update).not.toHaveBeenCalled();
  });

  it('publishes nothing and keeps the pricing cache when nothing changed', async () => {
    const { service, events, invalidate } = setup();
    await service.setServiceSetup(
      'loc-1',
      'staff-1',
      { serviceIds: ['s2', 's1'] },
      ACTOR,
    );
    events.expectNotPublished();
    expect(invalidate).not.toHaveBeenCalledWith(
      CacheDependency.pricing('loc-1'),
    );
  });

  it('runs the personal price step after the services, in the same transaction, and audits its lines', async () => {
    const { service, tx, events, invalidate } = setup();
    const order: string[] = [];
    tx.staffService.createMany.mockImplementation(() => {
      order.push('services');
      return Promise.resolve({ count: 1 });
    });
    await service.setServiceSetup(
      'loc-1',
      'staff-1',
      { serviceIds: ['s1', 's2', 's3'] },
      ACTOR,
      () => {
        expect(requireTransaction()).toBe(tx);
        order.push('prices');
        return Promise.resolve([{ field: 'Cut', from: '5.00', to: '10.00' }]);
      },
    );
    expect(order).toEqual(['services', 'prices']);
    expect(events.published).toHaveLength(1);
    expect(events.published[0].input.audit?.payload).toMatchObject({
      prices: [{ field: 'Cut', from: '5.00', to: '10.00' }],
    });
    expect(invalidate).toHaveBeenCalledWith(CacheDependency.pricing('loc-1'));
  });

  it('audits a price-only save', async () => {
    const { service, events } = setup();
    await service.setServiceSetup(
      'loc-1',
      'staff-1',
      { serviceIds: ['s1', 's2'] },
      ACTOR,
      () => Promise.resolve([{ field: 'Cut', from: '10.00', to: '12.00' }]),
    );
    events.expectPublished(StaffUpdated, { staffId: 'staff-1' });
  });
});
