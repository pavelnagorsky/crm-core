import { Prisma } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { ResourceAggregatesService } from './resource-aggregates.service.js';

describe('ResourceAggregatesService', () => {
  it('groups the lines of resources by their card, without Staff', async () => {
    const db = {
      $queryRaw: vi
        .fn()
        .mockResolvedValue([{ staffId: 'r1', visits: 3n, revenue: '90.5' }]),
    };
    const service = new ResourceAggregatesService(testDb(db));
    const rows = await service.performance({
      locationIds: ['l1'],
      from: new Date('2026-12-01T00:00:00Z'),
      to: new Date('2026-12-08T00:00:00Z'),
    });
    const query = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(query.sql).toContain('bi."staffKind" = ?::"StaffKind"');
    expect(query.sql).toContain('GROUP BY bi."staffId"');
    expect(query.sql).not.toContain('"Staff"');
    expect(query.values).toContain('RESOURCE');
    expect(query.values).toContain('COMPLETED');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ staffId: 'r1', visits: 3 });
    expect(rows[0].revenue.toFixed(2)).toBe('90.50');
  });
});
