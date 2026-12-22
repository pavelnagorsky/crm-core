import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { ACTIVE_BRAND_WHERE } from '../../shared/database/fragments/active-business.where.js';

/** Read API of certificate and abonement templates for other modules. */
@Injectable()
export class LoyaltyTemplatesFacade {
  constructor(private readonly db: DatabaseService) {}

  /** The brand sells certificates or abonements: it has a template of either. */
  async hasAnyTemplate(brandId: string): Promise<boolean> {
    const where = { brandId, brand: ACTIVE_BRAND_WHERE };
    const [certificates, abonements] = await Promise.all([
      this.db.certificateTemplate.count({ where }),
      this.db.abonementTemplate.count({ where }),
    ]);
    return certificates + abonements > 0;
  }
}
