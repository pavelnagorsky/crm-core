import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { UpdateAiPacksDto } from '../../dto/update-ai-packs.dto.js';
import { AiPackWithPrices } from '../../interfaces/ai-pack-with-prices.interface.js';

/** Owns AiPack and AiPackPrice: the packs of dialogues on sale. */
@Injectable()
export class AiPackService {
  constructor(private readonly db: DatabaseService) {}

  /** From the smallest, the ones off sale too. */
  findAll(tx: Prisma.TransactionClient = this.db): Promise<AiPackWithPrices[]> {
    return tx.aiPack.findMany({
      include: {
        prices: { orderBy: [{ countryCode: 'asc' }, { billingPeriod: 'asc' }] },
      },
      orderBy: { dialogs: 'asc' },
    });
  }

  /** The whole list at once. Paid months keep their size, open requests their amount. */
  async replace({ packs }: UpdateAiPacksDto): Promise<AiPackWithPrices[]> {
    this.assertOneCurrency(packs);
    const sizes = packs.map(({ dialogs }) => dialogs);
    return this.db.$transaction(async (tx) => {
      await tx.aiPack.deleteMany({ where: { dialogs: { notIn: sizes } } });
      for (const { dialogs, active } of packs)
        await tx.aiPack.upsert({
          where: { dialogs },
          create: { dialogs, active },
          update: { active },
        });
      await tx.aiPackPrice.deleteMany({});
      await tx.aiPackPrice.createMany({
        data: packs.flatMap(({ dialogs, prices }) =>
          prices.map((price) => ({ ...price, dialogs })),
        ),
      });
      return this.findAll(tx);
    });
  }

  /** The difference between two packs is counted in one currency. */
  private assertOneCurrency(packs: UpdateAiPacksDto['packs']): void {
    const currencies = new Map<string, string>();
    for (const { countryCode, currency } of packs.flatMap((p) => p.prices)) {
      if ((currencies.get(countryCode) ?? currency) !== currency)
        throw new AppException(
          ErrorCode.BILLING_PRICE_CURRENCY_MISMATCH,
          HttpStatus.CONFLICT,
          { countryCode },
        );
      currencies.set(countryCode, currency);
    }
  }
}
