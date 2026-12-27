import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  containsPattern,
  normalizeSearchText,
  taxIdSearchDigits,
} from '../../../../shared/utils/search-text.js';
import { BrandDirectoryEntry } from '../interfaces/brand-directory-entry.interface.js';

/** Businesses for the platform admin, the deleted ones included. */
@Injectable()
export class BrandDirectoryService {
  constructor(private readonly db: DatabaseService) {}

  /** Without ids: every business. */
  async findMany(ids?: string[]): Promise<BrandDirectoryEntry[]> {
    if (ids && !ids.length) return [];
    return this.db.brand.findMany({
      where: ids ? { id: { in: [...new Set(ids)] } } : {},
      select: {
        id: true,
        name: true,
        legalName: true,
        taxId: true,
        createdAt: true,
        deletedAt: true,
      },
    });
  }

  /** Ids of businesses whose name, legal name or taxpayer number holds the text. */
  async search(text: string): Promise<string[]> {
    const term = normalizeSearchText(text);
    if (!term) return [];
    const pattern = containsPattern(term);
    const taxId = taxIdSearchDigits(term);
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT b."id" FROM "Brand" b
      WHERE translate(lower(b."name"), 'ё', 'е') LIKE ${pattern}
        OR translate(lower(b."legalName"), 'ё', 'е') LIKE ${pattern}
        OR translate(lower(b."taxId"), 'ё', 'е') LIKE ${pattern}
        ${
          taxId
            ? Prisma.sql`OR regexp_replace(b."taxId", '[^0-9]', '', 'g') = ${taxId}`
            : Prisma.empty
        }`;
    return rows.map((row) => row.id);
  }
}
