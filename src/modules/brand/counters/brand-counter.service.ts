import { Injectable, NotFoundException } from '@nestjs/common';
import { BrandCounter, BrandCounterKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';

@Injectable()
export class BrandCounterService {
  constructor(private readonly db: DatabaseService) {}

  next(brandId: string, kind: BrandCounterKind): Promise<number> {
    return this.upsert(Prisma.sql`
      VALUES (${brandId}, ${kind}::"BrandCounterKind", 1)
    `);
  }

  nextForLocation(locationId: string, kind: BrandCounterKind): Promise<number> {
    return this.upsert(
      Prisma.sql`
        SELECT l."brandId", ${kind}::"BrandCounterKind", 1
        FROM "Location" l
        WHERE l."id" = ${locationId}
      `,
    );
  }

  private async upsert(source: Prisma.Sql): Promise<number> {
    requireTransaction();
    const rows = await this.db.$queryRaw<
      Pick<BrandCounter, 'value'>[]
    >(Prisma.sql`
      INSERT INTO "BrandCounter" ("brandId", "kind", "value")
      ${source}
      ON CONFLICT ("brandId", "kind")
      DO UPDATE SET "value" = "BrandCounter"."value" + 1
      RETURNING "value"
    `);
    const value = rows[0]?.value;
    if (value === undefined) throw new NotFoundException('Location not found');
    return value;
  }
}
