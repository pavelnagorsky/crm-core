import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AUTOMATIC_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BONUS_LEVELS_MAX } from '../constants/loyalty-bonuses.constants.js';
import { BonusLevelsPlan } from '../interfaces/bonus-levels-plan.interface.js';
import { BonusProgramData } from '../interfaces/bonus-program-data.interface.js';
import { BonusProgramSaved } from '../interfaces/bonus-program-saved.interface.js';
import { BonusProgramWithLevels } from '../interfaces/bonus-program-with-levels.interface.js';

const WITH_LEVELS = {
  levels: { orderBy: { sortOrder: 'asc' } },
} as const satisfies Prisma.LoyaltyBonusProgramInclude;

/**
 * The bonus program and its levels (docs/loyalty-stage2-api.md, sections 1 and 2): the only owner
 * of their tables. A low module with no imports, so pricing and loyalty can read the program
 * without the purchase machinery of loyalty-bonuses.
 */
@Injectable()
export class BonusProgramFacade {
  constructor(private readonly db: DatabaseService) {}

  /** The program with its levels by ascending threshold; null - never set up. */
  find(brandId: string): Promise<BonusProgramWithLevels | null> {
    return this.db.loyaltyBonusProgram.findUnique({
      where: { brandId },
      include: WITH_LEVELS,
    });
  }

  /** Whether the brand's program is on; a program never set up counts as off. */
  async isEnabled(brandId: string): Promise<boolean> {
    const program = await this.db.loyaltyBonusProgram.findUnique({
      where: { brandId },
      select: { enabled: true },
    });
    return program?.enabled ?? false;
  }

  /** Brands whose program is on and that jobs may work on: the daily bonus job walks them. */
  async enabledBrandIds(): Promise<string[]> {
    const rows = await this.db.loyaltyBonusProgram.findMany({
      where: { enabled: true, brand: AUTOMATIC_BRAND_WHERE },
      select: { brandId: true },
      orderBy: { brandId: 'asc' },
    });
    return rows.map((row) => row.brandId);
  }

  /**
   * Writes the whole program: the columns, the levels of the plan at their places, the dropped
   * levels deleted. The caller holds the program lock and has moved accounts off the dropped
   * levels. `enabledAt` is set on a switch-on.
   */
  async replace(
    brandId: string,
    data: BonusProgramData,
    plan: BonusLevelsPlan,
    now: Date,
  ): Promise<BonusProgramSaved> {
    requireTransaction();
    const before = await this.find(brandId);
    const columns = {
      enabled: data.enabled,
      countPurchasesFrom: TimeUtils.dateOnly(data.countPurchasesFrom),
      maxPaymentPercent: data.maxPaymentPercent,
      bonusSpendScope: data.bonusSpendScope,
      earnOnPrepaidSales: data.earnOnPrepaidSales,
      expiryDays: data.expiryDays,
      welcomeBonus: data.welcomeBonus,
      referralBonus: data.referralBonus,
      referralMonthlyLimit: data.referralMonthlyLimit,
      ...(data.enabled && !before?.enabled ? { enabledAt: now } : {}),
    };
    await this.db.loyaltyBonusProgram.upsert({
      where: { brandId },
      create: { brandId, ...columns },
      update: columns,
    });
    if (plan.deletedIds.length)
      await this.db.loyaltyLevel.deleteMany({
        where: { brandId, id: { in: plan.deletedIds } },
      });
    // Kept levels move out of the way first: (brandId, sortOrder) is unique.
    for (const [index, level] of plan.levels.entries())
      if (level.id)
        await this.db.loyaltyLevel.update({
          where: { id: level.id },
          data: { sortOrder: BONUS_LEVELS_MAX + index },
        });
    for (const [sortOrder, level] of plan.levels.entries()) {
      const values = {
        sortOrder,
        name: level.name.trim(),
        threshold: level.threshold,
        rewardType: level.rewardType,
        servicesPercent: level.servicesPercent,
        productsPercent: level.productsPercent,
      };
      if (level.id)
        await this.db.loyaltyLevel.update({
          where: { id: level.id },
          data: values,
        });
      else await this.db.loyaltyLevel.create({ data: { brandId, ...values } });
    }
    const after = await this.find(brandId);
    return { before, after: after!, deletedLevelIds: plan.deletedIds };
  }
}
