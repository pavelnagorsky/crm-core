import { LoyaltyPurchaseSource, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BONUS_PREVIEW_MONTHS } from '../constants/loyalty-bonuses.constants.js';
import { BonusPreviewPeriods } from '../interfaces/bonus-preview-periods.interface.js';
import { BonusPreviewRow } from '../interfaces/bonus-preview-row.interface.js';
import { BonusPreviewStats } from '../interfaces/bonus-preview-stats.interface.js';
import { moneyShare } from './purchase-amounts.rules.js';

/** Digits of a share in the answer: 0.8125. */
const SHARE_DIGITS = 4;

/** Month bounds in the brand zone: the last 3 full months and the last one; the current month is out. */
export function previewPeriods(now: Date, timezone: string): BonusPreviewPeriods {
  const { year, month } = TimeUtils.toZonedParts(now, timezone);
  const monthStart = (shift: number) =>
    TimeUtils.zonedDayStart(year, month + shift, 1, timezone);
  const last = new Date(Date.UTC(year, month - 2, 1));
  return {
    checkFrom: monthStart(-BONUS_PREVIEW_MONTHS),
    to: monthStart(0),
    lastMonthFrom: monthStart(-1),
    lastMonth: TimeUtils.dateOnlyStr(last).slice(0, 7),
  };
}

/**
 * The raw numbers of the setup hints (docs/loyalty-stage2-api.md, section 2a) from the active
 * purchases of the periods: money as the accrual counts it, certificates and bonuses taken off
 * services and products in proportion; certificates and abonements sold apart from services.
 */
export function previewStats(
  rows: readonly BonusPreviewRow[],
  periods: BonusPreviewPeriods,
  newClientsCount: number,
  currency: string,
): BonusPreviewStats {
  const visits = rows.filter((row) => row.source === LoyaltyPurchaseSource.BOOKING);
  const visitMoney = split(visits);
  const lastMonthRows = rows.filter((row) => row.occurredAt >= periods.lastMonthFrom);
  const lastMonthMoney = split(lastMonthRows);
  const servicesShare = visits.length
    ? share(visitMoney.services, visitMoney.services.plus(visitMoney.products))
    : null;
  return {
    currency,
    averageCheck: visits.length
      ? MoneyUtils.quantize(
          visits
            .reduce((sum, row) => sum.plus(row.spendAmount), MoneyUtils.decimal(0))
            .div(visits.length),
        )
      : null,
    servicesShare,
    productsShare: servicesShare === null ? null : round(1 - servicesShare),
    lastMonth: lastMonthRows.length
      ? {
          month: periods.lastMonth,
          visitsCount: lastMonthRows.filter(
            (row) => row.source === LoyaltyPurchaseSource.BOOKING,
          ).length,
          servicesAmount: MoneyUtils.quantize(lastMonthMoney.services),
          productsAmount: MoneyUtils.quantize(lastMonthMoney.products),
          prepaidAmount: MoneyUtils.quantize(lastMonthMoney.prepaid),
          newClientsCount,
        }
      : null,
  };
}

/** Money of the rows by part: services without certificates and abonements, products, certificates and abonements. */
function split(rows: readonly BonusPreviewRow[]): {
  services: Prisma.Decimal;
  products: Prisma.Decimal;
  prepaid: Prisma.Decimal;
} {
  let services = MoneyUtils.decimal(0);
  let products = MoneyUtils.decimal(0);
  let prepaid = MoneyUtils.decimal(0);
  for (const row of rows) {
    const money = moneyShare(row);
    services = services.plus(row.servicesAmount.minus(row.prepaidAmount).mul(money));
    products = products.plus(row.productsAmount.mul(money));
    prepaid = prepaid.plus(row.prepaidAmount.mul(money));
  }
  return { services, products, prepaid };
}

/** A part of a whole as 0-1; a whole of 0 counts as all services (the sample check of the cabinet). */
function share(part: Prisma.Decimal, whole: Prisma.Decimal): number {
  return whole.isZero() ? 1 : round(part.div(whole).toNumber());
}

function round(value: number): number {
  return Number(value.toFixed(SHARE_DIGITS));
}
