import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
import { ServiceBundleReadService } from './service-bundle-read.service.js';

describe('ServiceBundleReadService', () => {
  const findMany = vi.fn();
  const service = new ServiceBundleReadService(
    testDb({
      serviceBundle: { findMany },
    }),
  );

  beforeEach(() => {
    findMany.mockReset();
    findMany.mockResolvedValue([]);
  });

  it('catalog search loads only selected catalog entries in the caller transaction', async () => {
    await inTransaction(
      {
        serviceBundle: { findMany },
      },
      () => service.resolveCatalogEntries('business-1', ['selected']),
    );

    expect(findMany.mock.calls[0][0].where).toEqual({
      location: { deletedAt: null, brand: { deletedAt: null } },
      locationId: 'business-1',
      id: { in: ['selected'] },
    });
    expect(findMany.mock.calls[0][0].include.category).toEqual({
      select: { name: true },
    });
    expect(
      findMany.mock.calls[0][0].include.items.include.service.select,
    ).toEqual({
      title: true,
      price: true,
      durationMinutes: true,
      bufferMinutes: true,
    });
  });
});
