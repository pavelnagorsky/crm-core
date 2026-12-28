import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { phoneSearchNeedles } from '../../../../shared/utils/search-text.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { DirectoryLocation } from '../interfaces/directory-location.interface.js';

/** Living locations for the platform admin. */
@Injectable()
export class LocationDirectoryService {
  constructor(private readonly db: DatabaseService) {}

  /** Ids of businesses with a location that has this phone. */
  async findBrandIdsByPhone(text: string): Promise<string[]> {
    const needles = phoneSearchNeedles(text);
    if (!needles.length) return [];
    const digits = Prisma.sql`regexp_replace(l."phone", '[^0-9]', '', 'g')`;
    const rows = await this.db.$queryRaw<{ brandId: string }[]>`
      SELECT DISTINCT l."brandId" FROM "Location" l
      WHERE l."deletedAt" IS NULL AND (${Prisma.join(
        needles.map((needle) => Prisma.sql`${digits} LIKE ${`%${needle}%`}`),
        ' OR ',
      )})`;
    return rows.map((row) => row.brandId);
  }

  async byBrands(ids: string[]): Promise<DirectoryLocation[]> {
    if (!ids.length) return [];
    return this.db.location.findMany({
      where: { brandId: { in: [...new Set(ids)] }, deletedAt: null },
      select: {
        id: true,
        brandId: true,
        name: true,
        businessType: true,
        city: true,
        addressLine: true,
        countryCode: true,
        currency: true,
        timezone: true,
        phone: true,
        bookingVisibility: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }
}
