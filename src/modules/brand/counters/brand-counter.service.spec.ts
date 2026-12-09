import { BrandCounterKind, Prisma } from '@prisma/client';
import { BrandCounterService } from './brand-counter.service.js';

describe('BrandCounterService', () => {
  const service = new BrandCounterService();

  function tx(value: number) {
    return { $queryRaw: vi.fn().mockResolvedValue([{ value }]) };
  }

  function sql(client: ReturnType<typeof tx>): {
    text: string;
    params: unknown[];
  } {
    const query = client.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    return { text: query.sql.replace(/\s+/g, ' ').trim(), params: query.values };
  }

  it('takes a brand number from its own counter row', async () => {
    const client = tx(9);
    await expect(
      service.next(
        client as never,
        'brand-1',
        BrandCounterKind.CERTIFICATE,
      ),
    ).resolves.toBe(9);
    const query = sql(client);
    expect(query.text).toBe(
      'INSERT INTO "BrandCounter" ("brandId", "kind", "value") VALUES (?, ?::"BrandCounterKind", 1) ON CONFLICT ("brandId", "kind") DO UPDATE SET "value" = "BrandCounter"."value" + 1 RETURNING "value"',
    );
    expect(query.params).toEqual(['brand-1', BrandCounterKind.CERTIFICATE]);
  });

  it('looks up the brand of a location in the counter upsert', async () => {
    const client = tx(12);
    await expect(
      service.nextForLocation(
        client as never,
        'location-1',
        BrandCounterKind.ORDER,
      ),
    ).resolves.toBe(12);
    const query = sql(client);
    expect(query.text).toContain(
      'SELECT l."brandId", ?::"BrandCounterKind", 1 FROM "Location" l WHERE l."id" = ?',
    );
    expect(query.text).toContain(
      'ON CONFLICT ("brandId", "kind") DO UPDATE SET "value" = "BrandCounter"."value" + 1 RETURNING "value"',
    );
    expect(query.params).toEqual([BrandCounterKind.ORDER, 'location-1']);
  });
});
