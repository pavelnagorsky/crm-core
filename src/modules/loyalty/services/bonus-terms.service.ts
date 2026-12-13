import { Injectable } from '@nestjs/common';
import { LoyaltyAccountType, LoyaltyRewardType, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { BonusEligibleBase } from '../interfaces/bonus-eligible-base.interface.js';
import { BonusLevelDiscount } from '../interfaces/bonus-level-discount.interface.js';
import { BonusPaymentInfo } from '../interfaces/bonus-payment-info.interface.js';
import { BonusPaymentTerms } from '../interfaces/bonus-payment-terms.interface.js';
import { bonusPaymentInfo } from '../rules/bonus-payment.rules.js';

type Tx = Prisma.TransactionClient;

/**
 * What the bonus program means for one client now (docs/loyalty-stage2-api.md, sections 5 and 6):
 * the discount of their level and the terms of paying with bonuses. Reads the program through
 * BonusProgramFacade and the bonus account of the client; writes nothing.
 */
@Injectable()
export class BonusTermsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly program: BonusProgramFacade,
  ) {}

  /** Paying with bonuses in the brand; null - the program was never set up. */
  async terms(brandId: string, tx?: Tx): Promise<BonusPaymentTerms | null> {
    const program = await this.program.find(brandId, tx);
    return program
      ? {
          enabled: program.enabled,
          maxPaymentPercent: program.maxPaymentPercent,
          spendScope: program.bonusSpendScope,
        }
      : null;
  }

  /** The bonus account of the client (id and balance), not locked; null when there is none yet. */
  account(
    brandId: string,
    clientId: string,
    tx?: Tx,
  ): Promise<{ id: string; clientId: string | null; balance: Prisma.Decimal } | null> {
    return (tx ?? this.db).loyaltyAccount.findFirst({
      where: { brandId, clientId, type: LoyaltyAccountType.BONUS },
      select: { id: true, clientId: true, balance: true },
    });
  }

  /**
   * The discount of the client's level: the program is on, the level (the first one without an
   * account level) gives a DISCOUNT and a percent above 0. Null otherwise.
   */
  async levelDiscountFor(
    brandId: string,
    clientId: string,
    tx?: Tx,
  ): Promise<BonusLevelDiscount | null> {
    const program = await this.program.find(brandId, tx);
    if (!program?.enabled || !program.levels.length) return null;
    const account = await (tx ?? this.db).loyaltyAccount.findFirst({
      where: { brandId, clientId, type: LoyaltyAccountType.BONUS },
      select: { levelId: true },
    });
    const level =
      program.levels.find((item) => item.id === account?.levelId) ?? program.levels[0];
    if (level.rewardType !== LoyaltyRewardType.DISCOUNT) return null;
    const servicesBp = positiveBp(level.servicesPercent);
    const productsBp = positiveBp(level.productsPercent);
    if (servicesBp === null && productsBp === null) return null;
    return { levelName: level.name, servicesBp, productsBp };
  }

  /** The bonus line of the payment window for the client of an order and its eligible lines. */
  async paymentInfo(
    brandId: string,
    clientId: string | null,
    base: BonusEligibleBase,
  ): Promise<BonusPaymentInfo> {
    const [terms, account] = await Promise.all([
      this.terms(brandId),
      clientId ? this.account(brandId, clientId) : Promise.resolve(null),
    ]);
    return bonusPaymentInfo(terms, clientId, account, base);
  }
}

function positiveBp(percent: Prisma.Decimal): number | null {
  const bp = MoneyUtils.toMinor(percent);
  return bp > 0 ? bp : null;
}
