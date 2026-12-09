import { Injectable, NotFoundException } from '@nestjs/common';
import { BrandCounter, BrandCounterKind, Prisma } from '@prisma/client';

@Injectable()
export class BrandCounterService {
  next(
    tx: Prisma.TransactionClient,
    brandId: string,
    kind: BrandCounterKind,
  ): Promise<number> {
    return this.upsert(tx, Prisma.sql`
      VALUES (${brandId}, ${kind}::"BrandCounterKind", 1)
    `);
  }

  nextForLocation(
    tx: Prisma.TransactionClient,
    locationId: string,
    kind: BrandCounterKind,
  ): Promise<number> {
    return this.upsert(
      tx,
      Prisma.sql`
        SELECT l."brandId", ${kind}::"BrandCounterKind", 1
        FROM "Location" l
        WHERE l."id" = ${locationId}
      `,
    );
  }

  private async upsert(
    tx: Prisma.TransactionClient,
    source: Prisma.Sql,
  ): Promise<number> {
    const rows = await tx.$queryRaw<Pick<BrandCounter, 'value'>[]>(Prisma.sql`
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
