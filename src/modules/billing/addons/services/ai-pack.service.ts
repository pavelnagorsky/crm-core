import { HttpStatus, Injectable } from '@nestjs/common';
import { AiFeature, Prisma, SubscriptionPaymentStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AI_FEATURES } from '../../constants/ai-features.js';
import { UpdateAiPacksDto } from '../../dto/update-ai-packs.dto.js';
import { AiPackInUse } from '../../interfaces/ai-pack-in-use.interface.js';
import { AiPackWithPrices } from '../../interfaces/ai-pack-with-prices.interface.js';
import { AiAddonService } from './ai-addon.service.js';

type Tx = Prisma.TransactionClient;

const FEATURE = AiFeature.CLIENT_BOOKING;

/** Owns AiPack and AiPackPrice: the packs of dialogues on sale. */
@Injectable()
export class AiPackService {
  constructor(
    private readonly db: DatabaseService,
    private readonly addons: AiAddonService,
  ) {}

  /** From the smallest, the ones off sale too. */
  findAll(tx: Tx = this.db): Promise<AiPackWithPrices[]> {
    return tx.aiPack.findMany({
      include: {
        prices: { orderBy: [{ countryCode: 'asc' }, { billingPeriod: 'asc' }] },
      },
      orderBy: { dialogs: 'asc' },
    });
  }

  async findAllInUse(): Promise<AiPackInUse[]> {
    const [packs, counts] = await Promise.all([
      this.findAll(),
      this.addons.countByPack(FEATURE),
    ]);
    return packs.map((pack) => ({
      ...pack,
      activeCount: counts.get(pack.dialogs) ?? 0,
    }));
  }

  /** The whole list at once. Paid months keep their size, open requests their amount. */
  async replace({ packs }: UpdateAiPacksDto): Promise<AiPackInUse[]> {
    this.assertOneCurrency(packs);
    const sizes = packs.map(({ dialogs }) => dialogs);
    await this.db.$transaction(async (tx) => {
      await this.assertRemovable(sizes, tx);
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
    });
    return this.findAllInUse();
  }

  /** Regular income is counted by the price of a paid pack, and an open request buys the pack. */
  private async assertRemovable(keep: number[], tx: Tx): Promise<void> {
    const removed = await tx.aiPack.findMany({
      where: { dialogs: { notIn: keep } },
      select: { dialogs: true },
    });
    if (!removed.length) return;
    const counts = await this.addons.countByPack(FEATURE, new Date(), tx);
    const requested = await tx.subscriptionPayment.findMany({
      where: {
        purpose: AI_FEATURES[FEATURE].purpose,
        status: SubscriptionPaymentStatus.PENDING,
      },
      select: { addonDialogs: true },
    });
    const dialogs = removed
      .map((pack) => pack.dialogs)
      .filter(
        (size) =>
          counts.has(size) ||
          requested.some(({ addonDialogs }) => addonDialogs === size),
      );
    if (dialogs.length)
      throw new AppException(ErrorCode.AI_PACK_IN_USE, HttpStatus.CONFLICT, {
        dialogs,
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
