import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';
import { DirectoryLocation } from '../interfaces/directory-location.interface.js';

/** Living locations for the platform admin. */
@Injectable()
export class LocationDirectoryService {
  constructor(private readonly db: DatabaseService) {}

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
