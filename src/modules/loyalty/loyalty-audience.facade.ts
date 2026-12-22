import { Injectable } from '@nestjs/common';
import { LoyaltyAccountStatus, LoyaltyAccountType, LoyaltyBonusProgram } from '@prisma/client';
import { DatabaseService } from '../../database/database.service.js';
import { ACTIVE_BRAND_WHERE } from '../../shared/database/fragments/active-business.where.js';
import { TimeUtils } from '../../shared/time/time.utils.js';
import { bonusBurnDay, bonusBurnWhere } from '../loyalty-bonuses/program/rules/bonus-burn.rules.js';

/**
 * Loyalty facts the audience of a one-off mailing is filtered by (docs/mailings-plan.md,
 * section 13.5): levels, bonuses about to burn, abonements about to end. Read only.
 */
@Injectable()
export class LoyaltyAudienceFacade {
  constructor(private readonly db: DatabaseService) {}

  /** The level of every client with a bonus account; null - the first level. */
  async bonusLevels(brandId: string): Promise<Map<string, string | null>> {
    const rows = await this.db.loyaltyAccount.findMany({
      where: { brandId, type: LoyaltyAccountType.BONUS, clientId: { not: null } },
      select: { clientId: true, levelId: true },
    });
    return new Map(rows.map((row) => [row.clientId!, row.levelId]));
  }

  /** Clients whose bonuses burn from `today` to `untilDay` inclusive, days in the brand zone. */
  async clientsWithBurningBonuses(
    brandId: string,
    program: Pick<LoyaltyBonusProgram, 'enabled' | 'enabledAt' | 'expiryDays'>,
    timezone: string,
    today: string,
    untilDay: string,
  ): Promise<Set<string>> {
    const where = program.enabled ? bonusBurnWhere(program, untilDay, timezone) : null;
    if (!where) return new Set();
    const rows = await this.db.loyaltyAccount.findMany({
      where: { ...where, brandId, type: LoyaltyAccountType.BONUS, clientId: { not: null } },
      select: { clientId: true, balance: true, lastActivityOn: true, createdAt: true },
    });
    const result = new Set<string>();
    for (const row of rows) {
      const day = bonusBurnDay({ ...row, balance: row.balance.toNumber() }, program, timezone);
      if (day !== null && day >= today && day <= untilDay) result.add(row.clientId!);
    }
    return result;
  }

  /**
   * Clients with an active abonement that is about to end: `visitsLeft` visits or fewer left, or
   * its last day by `untilDay`. An abonement past its last day is not counted.
   */
  async clientsWithEndingAbonements(
    brandId: string,
    today: string,
    untilDay: string,
    visitsLeft: number,
  ): Promise<Set<string>> {
    const rows = await this.db.loyaltyAccount.findMany({
      where: {
        brandId,
        type: LoyaltyAccountType.ABONEMENT,
        status: LoyaltyAccountStatus.ACTIVE,
        clientId: { not: null },
        balance: { gt: 0 },
        AND: [
          { OR: [{ validUntil: null }, { validUntil: { gte: TimeUtils.dateOnly(today) } }] },
          {
            OR: [
              { balance: { lte: visitsLeft } },
              { validUntil: { lte: TimeUtils.dateOnly(untilDay) } },
            ],
          },
        ],
      },
      select: { clientId: true },
    });
    return new Set(rows.map((row) => row.clientId!));
  }

  /** The brand sells abonements: it has an abonement template. */
  async hasAbonementTemplates(brandId: string): Promise<boolean> {
    return (
      (await this.db.abonementTemplate.count({ where: { brandId, brand: ACTIVE_BRAND_WHERE } })) > 0
    );
  }
}
