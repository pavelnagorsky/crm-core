import { Injectable } from '@nestjs/common';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';

/** Dialogues of people without a confirmed phone, by day and by period of the allowance. Owns ClientBotGuestUse. */
@Injectable()
export class ClientGuestUseService {
  constructor(private readonly db: DatabaseService) {}

  /** One more, however many ask at once; `limit: null`: only counted. False: all of them are used. */
  async takeOne(
    brandId: string,
    period: string,
    limit: number | null,
  ): Promise<boolean> {
    requireTransaction();
    await this.db.clientBotGuestUse.createMany({
      data: [{ brandId, period }],
      skipDuplicates: true,
    });
    const { count } = await this.db.clientBotGuestUse.updateMany({
      where: {
        brandId,
        period,
        used: limit === null ? undefined : { lt: limit },
      },
      data: { used: { increment: 1 } },
    });
    return count > 0;
  }

  async release(brandId: string, period: string): Promise<void> {
    requireTransaction();
    await this.db.clientBotGuestUse.updateMany({
      where: { brandId, period, used: { gt: 0 } },
      data: { used: { decrement: 1 } },
    });
  }

  async used(
    brandId: string,
    { day, period }: { day: string; period: string },
  ): Promise<{ day: number; period: number }> {
    const rows = await this.db.clientBotGuestUse.findMany({
      where: { brandId, period: { in: [day, period] } },
    });
    const of = (key: string) =>
      rows.find((row) => row.period === key)?.used ?? 0;
    return { day: of(day), period: of(period) };
  }
}
