import { describe, expect, it, vi } from 'vitest';
import { PaymentTrackingMode } from '../../location/enums/payment-tracking-mode.enum.js';
import { OrderStatus } from '../enums/order-status.enum.js';
import { OrderSearchService } from './order-search.service.js';

const since = new Date('2026-11-01T00:00:00.000Z');

function setup(mode: PaymentTrackingMode, ids: string[] = []) {
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
    getPaymentTracking: vi.fn().mockResolvedValue({ mode, since }),
  };
  const persistence = {
    search: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
    getStatusCounts: vi.fn().mockResolvedValue([]),
  };
  const aggregates = { notSpecifiedOrderIds: vi.fn().mockResolvedValue(ids) };
  const service = new OrderSearchService(
    locations as never,
    persistence as never,
    aggregates as never,
  );
  return { service, persistence, aggregates };
}

const page = { page: 1, pageSize: 10 };

describe('OrderSearchService paymentUnmarked', () => {
  it('lists without the unmarked filter as before', async () => {
    const { service, persistence, aggregates } = setup(
      PaymentTrackingMode.MANUAL,
    );
    await service.search('loc', page as never);
    expect(aggregates.notSpecifiedOrderIds).not.toHaveBeenCalled();
    expect(persistence.search).toHaveBeenCalledWith(
      'loc',
      page,
      undefined,
      undefined,
    );
  });

  it('takes the orders of the not specified list from the tracking start', async () => {
    const { service, persistence, aggregates } = setup(
      PaymentTrackingMode.MANUAL,
      ['o1', 'o2'],
    );
    await service.search('loc', { ...page, paymentUnmarked: true } as never);
    expect(aggregates.notSpecifiedOrderIds).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: 'loc', from: since }),
    );
    expect(persistence.search).toHaveBeenCalledWith(
      'loc',
      expect.objectContaining({ status: OrderStatus.ACTIVE }),
      undefined,
      ['o1', 'o2'],
    );
  });

  it('returns nothing when payment tracking is off', async () => {
    const { service, persistence, aggregates } = setup(
      PaymentTrackingMode.DISABLED,
    );
    const result = await service.search('loc', {
      ...page,
      paymentUnmarked: true,
    } as never);
    expect(result).toEqual({ items: [], totalItems: 0 });
    expect(aggregates.notSpecifiedOrderIds).not.toHaveBeenCalled();
    expect(persistence.search).not.toHaveBeenCalled();
  });

  it('returns nothing when every order is marked', async () => {
    const { service, persistence } = setup(PaymentTrackingMode.MANUAL, []);
    const result = await service.search('loc', {
      ...page,
      paymentUnmarked: true,
    } as never);
    expect(result.totalItems).toBe(0);
    expect(persistence.search).not.toHaveBeenCalled();
  });
});
