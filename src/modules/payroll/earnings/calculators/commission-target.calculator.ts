import { Injectable } from '@nestjs/common';
import { Prisma, StaffEarningType } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { CompensationPlanWithRates } from '../../compensation/interfaces/compensation-plan-with-rates.interface.js';
import { servicePercentOf } from '../../compensation/rules/compensation-plan.rules.js';
import { CommissionSourceLine } from '../interfaces/commission-source-line.interface.js';
import { CommissionTarget } from '../interfaces/commission-target.interface.js';
import { EarningCalculator } from './earning.calculator.js';

/**
 * What a source line should have earned its master in total, from the line as it is now and the
 * plan of the line (docs/refactoring-plan.md, D1). Pure: no database. Null - nothing: the line is
 * not active, has no master, or the plan pays no commission for it.
 *
 * Returns and refunds take a cumulative share, so the rows of a line always add up to the target
 * to the kopeck (B11). `rate`: the percent or money rate the line already earns at (its first row), kept
 * over the plan's current one, so a later plan never rewrites an old line (B12). A plan with
 * `excludeBonusPaidPart` takes the bonus share of the line out of its base
 * (docs/loyalty-stage2-api.md, section 13).
 */
@Injectable()
export class CommissionTargetCalculator {
  constructor(private readonly earnings: EarningCalculator) {}

  target(
    line: CommissionSourceLine,
    plan: CompensationPlanWithRates | null,
    rate: Prisma.Decimal | null = null,
  ): CommissionTarget | null {
    if (!line.active || !line.staffId || !plan) return null;
    switch (line.type) {
      case StaffEarningType.SERVICE_COMMISSION:
        return this.service(line, line.staffId, plan, rate);
      case StaffEarningType.PRODUCT_COMMISSION:
        return this.product(line, line.staffId, plan, rate);
      case StaffEarningType.LOYALTY_SALE_COMMISSION:
        return this.loyaltySale(line, line.staffId, plan, rate);
      case StaffEarningType.GROUP_SESSION_RATE:
        return this.perUnit(
          line.staffId,
          plan,
          rate ?? plan.groupSessionRate,
          1,
        );
      case StaffEarningType.GROUP_ATTENDEE_RATE:
        return this.perUnit(
          line.staffId,
          plan,
          rate ?? plan.groupAttendeeRate,
          line.attendees ?? 0,
        );
      default:
        return null;
    }
  }

  /** A visit item: its price by the plan's base (less the bonus share by the plan), at the rate of its service. */
  private service(
    line: CommissionSourceLine,
    staffId: string,
    plan: CompensationPlanWithRates,
    ratePercent: Prisma.Decimal | null,
  ): CommissionTarget | null {
    if (!line.serviceId) return null;
    const percent = ratePercent ?? servicePercentOf(plan, line.serviceId);
    if (percent === null) return null;
    const item = {
      customPrice: line.customPrice ?? null,
      chargedPrice: MoneyUtils.decimal(line.chargedPrice),
      listPrice: MoneyUtils.decimal(line.listPrice),
      abonementVisitPrice: line.abonementVisitPrice ?? null,
    };
    const full = this.earnings.serviceBase(item, plan.commissionBase);
    const base = this.earnings.serviceBase(
      item,
      plan.commissionBase,
      bonusPartOf(line, plan),
    );
    return this.result(staffId, base, percent, plan, deducted(full, base));
  }

  /**
   * A product line: the commission of the whole line less the commission of what posted returns
   * took back. A base equal to the line total loses the returned money; a LIST base above the
   * line total loses the same share of the base as of the quantity. The bonus share of what is
   * left comes off by the plan.
   */
  private product(
    line: CommissionSourceLine,
    staffId: string,
    plan: CompensationPlanWithRates,
    ratePercent: Prisma.Decimal | null,
  ): CommissionTarget | null {
    const percent = ratePercent ?? plan.productCommissionPercent;
    if (percent == null) return null;
    const lineTotal = MoneyUtils.decimal(line.lineTotal);
    const base = this.earnings.productBase(
      lineTotal,
      MoneyUtils.decimal(line.listLineTotal ?? line.lineTotal),
      plan.commissionBase,
    );
    const quantity = MoneyUtils.decimal(line.quantity);
    const returnedQuantity = MoneyUtils.decimal(line.returnedQuantity);
    const returnedBase =
      returnedQuantity.lte(0) || quantity.lte(0)
        ? MoneyUtils.decimal(0)
        : returnedQuantity.gte(quantity)
          ? base
          : base.equals(lineTotal)
            ? MoneyUtils.decimal(line.returnedLineTotal)
            : MoneyUtils.quantize(base.mul(returnedQuantity).div(quantity));
    const kept = Prisma.Decimal.max(base.minus(returnedBase), 0);
    const bonusBase = this.earnings.productBase(
      kept,
      kept,
      plan.commissionBase,
      bonusPartOf(line, plan),
    );
    const bonusPaid = deducted(kept, bonusBase);
    const amount = this.earnings
      .commission(base, percent)
      .minus(this.earnings.commission(returnedBase, percent))
      .minus(bonusPaid ? this.earnings.commission(bonusPaid, percent) : 0);
    return {
      staffId,
      amount: Prisma.Decimal.max(amount, 0),
      base: bonusBase,
      bonusPaidAmount: bonusPaid,
      ratePercent: MoneyUtils.decimal(percent),
      rateAmount: null,
      quantity: null,
      planId: plan.id,
    };
  }

  /**
   * A sold certificate or abonement: the commission of its price; money returned for it takes
   * back the same share (`commission × refunded / price`). A void without money back keeps it.
   */
  private loyaltySale(
    line: CommissionSourceLine,
    staffId: string,
    plan: CompensationPlanWithRates,
    ratePercent: Prisma.Decimal | null,
  ): CommissionTarget | null {
    const percent = ratePercent ?? plan.loyaltySaleCommissionPercent;
    if (percent == null) return null;
    const price = MoneyUtils.decimal(line.price);
    const full = this.earnings.commission(price, percent);
    const refunded = Prisma.Decimal.min(
      MoneyUtils.decimal(line.refundedAmount),
      price,
    );
    const taken =
      refunded.lte(0) || price.lte(0)
        ? MoneyUtils.decimal(0)
        : MoneyUtils.quantize(full.mul(refunded).div(price));
    return {
      staffId,
      amount: full.minus(taken),
      base: price,
      bonusPaidAmount: null,
      ratePercent: MoneyUtils.decimal(percent),
      rateAmount: null,
      quantity: null,
      planId: plan.id,
    };
  }

  /** A rate of a group session: for the session itself or for each person who came. */
  private perUnit(
    staffId: string,
    plan: CompensationPlanWithRates,
    rate: Prisma.Decimal | null,
    quantity: number,
  ): CommissionTarget | null {
    if (rate == null) return null;
    return {
      staffId,
      amount: MoneyUtils.quantize(rate.mul(quantity)),
      base: null,
      bonusPaidAmount: null,
      ratePercent: null,
      rateAmount: rate,
      quantity: MoneyUtils.decimal(quantity),
      planId: plan.id,
    };
  }

  private result(
    staffId: string,
    base: Prisma.Decimal,
    percent: Prisma.Decimal | string,
    plan: CompensationPlanWithRates,
    bonusPaidAmount: Prisma.Decimal | null,
  ): CommissionTarget {
    return {
      staffId,
      amount: this.earnings.commission(base, percent),
      base: MoneyUtils.quantize(base),
      bonusPaidAmount,
      ratePercent: MoneyUtils.decimal(percent),
      rateAmount: null,
      quantity: null,
      planId: plan.id,
    };
  }
}

/** The bonus share of the line when its plan excludes it; undefined otherwise. */
function bonusPartOf(
  line: CommissionSourceLine,
  plan: CompensationPlanWithRates,
): Prisma.Decimal | undefined {
  return plan.excludeBonusPaidPart && line.bonusPart?.gt(0)
    ? line.bonusPart
    : undefined;
}

/** What came off the base; null when nothing did. */
function deducted(
  full: Prisma.Decimal,
  base: Prisma.Decimal,
): Prisma.Decimal | null {
  const taken = MoneyUtils.quantize(full.minus(base));
  return taken.gt(0) ? taken : null;
}
