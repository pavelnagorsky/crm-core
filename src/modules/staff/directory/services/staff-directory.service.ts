import { Injectable } from '@nestjs/common';
import { Prisma, StaffKind, StaffStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { StaffCounts } from '../interfaces/staff-counts.interface.js';

/** Team sizes for the platform admin. */
@Injectable()
export class StaffDirectoryService {
  constructor(private readonly db: DatabaseService) {}

  /** Living locations only; a business without active cards has no entry. */
  async countsByBrands(ids: string[]): Promise<Map<string, StaffCounts>> {
    if (!ids.length) return new Map();
    const rows = await this.db.$queryRaw<(StaffCounts & { brandId: string })[]>`
      SELECT l."brandId",
        count(DISTINCT coalesce(s."userId", s."id"))
          FILTER (WHERE s."kind" = ${StaffKind.PERSON}::"StaffKind")::int AS "people",
        count(*) FILTER (WHERE s."kind" = ${StaffKind.RESOURCE}::"StaffKind")::int AS "devices"
      FROM "Staff" s
      JOIN "Location" l ON l."id" = s."locationId" AND l."deletedAt" IS NULL
      WHERE l."brandId" IN (${Prisma.join([...new Set(ids)])})
        AND s."status" = ${StaffStatus.ACTIVE}::"StaffStatus"
      GROUP BY l."brandId"`;
    return new Map(
      rows.map(({ brandId, people, devices }) => [
        brandId,
        { people, devices },
      ]),
    );
  }
}
