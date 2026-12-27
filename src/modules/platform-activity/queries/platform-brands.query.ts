import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { PlatformBrand } from '../interfaces/platform-brand.interface.js';

/** Every business, deleted ones too: their history stays in the platform numbers. Read only. */
@Injectable()
export class PlatformBrandsQuery {
  constructor(private readonly db: DatabaseService) {}

  list(brandIds?: readonly string[]): Promise<PlatformBrand[]> {
    return this.db.brand.findMany({
      where: brandIds ? { id: { in: [...brandIds] } } : {},
      select: { id: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
  }
}
