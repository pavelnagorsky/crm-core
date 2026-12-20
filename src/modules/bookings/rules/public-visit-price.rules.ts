import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PriceAdjustmentKind } from '../../pricing/engine/enums/price-adjustment-kind.enum.js';
import { QuoteContext } from '../../pricing/engine/interfaces/quote-context.interface.js';
import { QuoteLineRequest } from '../../pricing/engine/interfaces/quote-line-request.interface.js';
import { VisitTime } from '../../pricing/engine/interfaces/visit-time.interface.js';
import { PriceBook } from '../../pricing/engine/price-book.js';
import { PublicVisitPrice } from '../interfaces/public-visit-price.interface.js';

/** The total of a visit as a guest sees it. A promotion not shown as one is just the price. */
export function publicVisitPrice(
  book: PriceBook,
  bundleId: string | null,
  lines: QuoteLineRequest[],
  visit: VisitTime,
  context: QuoteContext | null,
): PublicVisitPrice {
  const { total, lines: quoted } = book.quote({
    bundleId,
    lines,
    visit,
    context,
  });
  // A shown promotion gets the old price next to it.
  const shown = quoted
    .map((line) => line.discount)
    .filter(
      (discount) =>
        discount !== null &&
        discount.kind === PriceAdjustmentKind.PROMOTION &&
        discount.publicTitle !== null,
    );
  const shownAmount = shown.reduce(
    (sum, discount) => sum - (discount?.amount ?? 0),
    0,
  );
  return {
    price: MoneyUtils.fromMinor(total),
    listPrice:
      shownAmount > 0 ? MoneyUtils.fromMinor(total + shownAmount) : null,
    promotionId: shown[0]?.ruleId ?? null,
    hourPrice: hourPrice(book, bundleId, lines, visit),
  };
}

/**
 * The price of an hour for the hint «После 18:00 час стоит ...»: one copy of the line (several tables of
 * «Несколько» are not added up); null without hourly lines or when they cost differently.
 */
function hourPrice(
  book: PriceBook,
  bundleId: string | null,
  lines: readonly QuoteLineRequest[],
  visit: VisitTime,
): Prisma.Decimal | null {
  const rates = new Set(
    lines
      .map((line) =>
        book.hourRateAt(line, line.outsideBundle ? null : bundleId, visit),
      )
      .filter((rate) => rate !== null),
  );
  return rates.size === 1 ? MoneyUtils.fromMinor([...rates][0]) : null;
}
