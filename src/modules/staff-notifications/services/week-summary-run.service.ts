import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';

/** Owns WeekSummaryRun: which brands are done for the week. */
@Injectable()
export class WeekSummaryRunService {
  constructor(private readonly db: DatabaseService) {}

  /** Of these brands the ones done for the Monday. */
  async done(brandIds: string[], monday: string): Promise<Set<string>> {
    if (!brandIds.length) return new Set();
    const rows = await this.db.weekSummaryRun.findMany({
      where: {
        brandId: { in: brandIds },
        monday: TimeUtils.dateOnly(monday),
      },
      select: { brandId: true },
    });
    return new Set(rows.map((row) => row.brandId));
  }

  /** Marks the brand done and runs `work` with it, all or nothing. False: another run was first. */
  finish(
    brandId: string,
    monday: string,
    work: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.weekSummaryRun.createMany({
        data: [{ brandId, monday: TimeUtils.dateOnly(monday) }],
        skipDuplicates: true,
      });
      if (!count) return false;
      await work(tx);
      return true;
    });
  }

  async deleteCreatedBefore(before: Date): Promise<number> {
    const { count } = await this.db.weekSummaryRun.deleteMany({
      where: { createdAt: { lt: before } },
    });
    return count;
  }
}
