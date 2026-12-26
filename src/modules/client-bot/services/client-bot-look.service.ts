import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { ClientBotLook } from '../interfaces/client-bot-look.interface.js';

/** How the bot of a brand looks in Telegram. The name of a salon is never inflected. */
@Injectable()
export class ClientBotLookService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brands: BrandService,
  ) {}

  async of(brandId: string): Promise<ClientBotLook> {
    const [brand, settings] = await Promise.all([
      this.brands.findById(brandId),
      this.db.clientBotSettings.findUnique({
        where: { brandId },
        select: { logoFile: { select: { url: true } } },
      }),
    ]);
    return {
      name: brand.name,
      description: `Бот салона «${brand.name}». Здесь можно записаться, перенести или отменить визит и получать напоминания.`,
      about: 'Запись, перенос визита и напоминания',
      logoUrl: settings?.logoFile?.url ?? brand.logoFile?.url ?? null,
    };
  }
}
