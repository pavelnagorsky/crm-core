import { DiscountCandidate } from '../interfaces/discount-candidate.interface.js';
import { LineQuote } from '../interfaces/line-quote.interface.js';
import { PriceAdjustment } from '../interfaces/price-adjustment.interface.js';
import { PromotionSkip } from '../interfaces/promotion-skip.interface.js';
import { QuoteContext } from '../interfaces/quote-context.interface.js';
import { QuoteRequest } from '../interfaces/quote-request.interface.js';

/**
 * Seats of a group service line (docs/companies-groups-tech.md, 7.1): each seat is priced alone,
 * the first is the client's with their abonement and personal discounts, the others are guests'.
 * Rounding and a fixed discount go by the seat, so three seats cost three times the price of one.
 */
export class SeatLinesCalculator {
  /** The request with a line per seat; null when no line has several seats. */
  static split(
    request: QuoteRequest,
    takesSeats: (serviceId: string) => boolean,
  ): { request: QuoteRequest; owners: number[] } | null {
    const seatsOf = (line: QuoteRequest['lines'][number]) =>
      takesSeats(line.serviceId) ? Math.max(1, line.people ?? 1) : 1;
    if (request.lines.every((line) => seatsOf(line) === 1)) return null;
    const context = request.context ?? null;
    const owners: number[] = [];
    const lines: QuoteRequest['lines'] = [];
    const choice: NonNullable<QuoteContext['choice']> = {};
    const abonementChoice: NonNullable<QuoteContext['abonementChoice']> = {};
    request.lines.forEach((line, owner) => {
      for (let seat = 0; seat < seatsOf(line); seat += 1) {
        const index = lines.length;
        lines.push(
          seatsOf(line) === 1
            ? line
            : {
                ...line,
                people: 1,
                ...(seat > 0 && { clientShare: false }),
              },
        );
        owners.push(owner);
        const picked = context?.choice?.[owner];
        if (picked !== undefined) choice[index] = picked;
        const abonement = context?.abonementChoice?.[owner];
        if (abonement !== undefined && seat === 0)
          abonementChoice[index] = abonement;
      }
    });
    return {
      owners,
      request: {
        ...request,
        lines,
        context:
          context === null ? null : { ...context, choice, abonementChoice },
      },
    };
  }

  /** The seats added up to their line; `lines` are the lines of the request before the split. */
  static join(
    seats: readonly LineQuote[],
    owners: readonly number[],
    lines: QuoteRequest['lines'],
  ): LineQuote[] {
    return lines.map((line, owner) => {
      const own = seats.filter((_, index) => owners[index] === owner);
      return own.length === 1 ? own[0] : joinSeats(own, line.customPrice);
    });
  }
}

function joinSeats(
  seats: readonly LineQuote[],
  customPrice: number | null,
): LineQuote {
  const [client] = seats;
  const sum = (
    field:
      | 'basePrice'
      | 'staffPrice'
      | 'listPrice'
      | 'discountTotal'
      | 'chargedPrice',
  ) => seats.reduce((total, seat) => total + seat[field], 0);
  const listPrice = sum('listPrice');
  const chargedPrice = sum('chargedPrice');
  const adjustments = joinLayers(seats.flatMap((seat) => seat.adjustments));
  const discount =
    seats.map((seat) => seat.discount).find((layer) => layer !== null) ?? null;
  const eligible = joinCandidates(
    seats.flatMap((seat) => seat.eligible),
    listPrice,
  );
  return {
    ...client,
    basePrice: sum('basePrice'),
    staffPrice: sum('staffPrice'),
    listPrice,
    discountTotal: sum('discountTotal'),
    chargedPrice,
    customPrice,
    total: customPrice ?? chargedPrice,
    adjustments,
    discount:
      discount &&
      adjustments.find((layer) => layerKey(layer) === layerKey(discount))!,
    eligible,
    ineligible: joinSkips(
      seats.flatMap((seat) => seat.ineligible),
      new Set(eligible.map((candidate) => candidate.ruleId)),
    ),
  };
}

function layerKey(
  layer: Pick<PriceAdjustment, 'kind' | 'ruleId' | 'title'>,
): string {
  return `${layer.kind}:${layer.ruleId ?? ''}:${layer.title}`;
}

function joinLayers(layers: readonly PriceAdjustment[]): PriceAdjustment[] {
  const joined = new Map<string, PriceAdjustment>();
  for (const layer of layers) {
    const same = joined.get(layerKey(layer));
    joined.set(layerKey(layer), {
      ...layer,
      amount: layer.amount + (same?.amount ?? 0),
    });
  }
  return [...joined.values()];
}

/** What each discount gives on all the seats it reaches, best first. */
function joinCandidates(
  candidates: readonly DiscountCandidate[],
  listPrice: number,
): DiscountCandidate[] {
  const joined = new Map<string, DiscountCandidate>();
  for (const candidate of candidates) {
    const amount =
      candidate.amount + (joined.get(layerKey(candidate))?.amount ?? 0);
    joined.set(layerKey(candidate), {
      ...candidate,
      amount,
      chargedPrice: listPrice - amount,
    });
  }
  return [...joined.values()].sort((a, b) => b.amount - a.amount);
}

/** A promotion that reaches at least one seat is not skipped. */
function joinSkips(
  skips: readonly PromotionSkip[],
  eligible: ReadonlySet<string | null>,
): PromotionSkip[] {
  return [
    ...new Map(
      [...skips].reverse().map((skip) => [skip.ruleId, skip] as const),
    ).values(),
  ].filter((skip) => !eligible.has(skip.ruleId));
}
