import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BundleAllocationCalculator } from './calculators/bundle-allocation.calculator.js';
import { GuestExtraCalculator } from './calculators/guest-extra.calculator.js';
import { LineSegmentsCalculator } from './calculators/line-segments.calculator.js';
import { RangeUnitsCalculator } from './calculators/range-units.calculator.js';
import { RoundingCalculator } from './calculators/rounding.calculator.js';
import { CalendarDayParser } from './compile/calendar-day.parser.js';
import { CompiledRule } from './compile/compiled-rule.js';
import { CompiledRuleSet } from './compile/compiled-rule-set.js';
import { RuleTargetContext } from './compile/interfaces/rule-target-context.interface.js';
import { RuleCompiler } from './compile/rule-compiler.js';
import {
  productTargetContext,
  serviceTargetContext,
} from './compile/rule-target-contexts.js';
import {
  ABONEMENT_PUBLIC_TITLE,
  clientDiscountTitles,
  abonementLayerTitle,
} from './constants/discount-titles.constants.js';
import { RANGE_BP } from './constants/range-units.constants.js';
import { AbonementMatcher } from './abonement-matcher.js';
import { BundlePricingMode } from './enums/bundle-pricing-mode.enum.js';
import { ClientDiscountSource } from './enums/client-discount-source.enum.js';
import { DiscountChoiceMode } from './enums/discount-choice-mode.enum.js';
import { PriceAdjustmentKind } from './enums/price-adjustment-kind.enum.js';
import {
  PriceTimeline,
  baseKey,
  bundleKey,
  levelKey,
  productKey,
  staffKey,
} from './price-timeline.js';
import { PriceRuleKind } from './enums/price-rule-kind.enum.js';
import { PriceRuleSkipReason } from './enums/price-rule-skip-reason.enum.js';
import { PriceValueType } from './enums/price-value-type.enum.js';
import { ProductUnit } from './enums/product-unit.enum.js';
import { PromoCodeStatus } from './enums/promo-code-status.enum.js';
import { RoundingMode } from './enums/rounding-mode.enum.js';
import { DaySegment } from './interfaces/day-segment.interface.js';
import { LineAbonementMatch } from './interfaces/line-abonement-match.interface.js';
import { DiscountCandidate } from './interfaces/discount-candidate.interface.js';
import { GuestExtra } from './interfaces/guest-extra.interface.js';
import { LineDiscountChoice } from './interfaces/line-discount-choice.interface.js';
import { LineDiscountOptions } from './interfaces/line-discount-options.interface.js';
import { LineDiscount } from './interfaces/line-discount.interface.js';
import { LineQuote } from './interfaces/line-quote.interface.js';
import { LineSegment } from './interfaces/line-segment.interface.js';
import { LineSpan } from './interfaces/line-span.interface.js';
import { ListedLine } from './interfaces/listed-line.interface.js';
import { PriceAdjustment } from './interfaces/price-adjustment.interface.js';
import { PriceRange } from './interfaces/price-range.interface.js';
import { PriceRuleNotApplied } from './interfaces/price-rule-not-applied.interface.js';
import { PricedSegment } from './interfaces/priced-segment.interface.js';
import { PriceScope } from './interfaces/price-scope.interface.js';
import { ProductExplanation } from './interfaces/product-explanation.interface.js';
import { ProductLineQuote } from './interfaces/product-line-quote.interface.js';
import { ProductQuoteLineRequest } from './interfaces/product-quote-line-request.interface.js';
import { ProductQuoteRequest } from './interfaces/product-quote-request.interface.js';
import { ProductsQuote } from './interfaces/products-quote.interface.js';
import { PricingBundleEntry } from './interfaces/pricing-bundle-entry.interface.js';
import { PricingLevelEntry } from './interfaces/pricing-level-entry.interface.js';
import { PricingProductEntry } from './interfaces/pricing-product-entry.interface.js';
import { PricingServiceEntry } from './interfaces/pricing-service-entry.interface.js';
import { PricingSnapshot } from './interfaces/pricing-snapshot.interface.js';
import { PricingStaffEntry } from './interfaces/pricing-staff-entry.interface.js';
import { PromoCodeResult } from './interfaces/promo-code-result.interface.js';
import { PromotionCheck } from './interfaces/promotion-check.interface.js';
import { PromotionSkip } from './interfaces/promotion-skip.interface.js';
import { QuoteContext } from './interfaces/quote-context.interface.js';
import { QuoteExplanation } from './interfaces/quote-explanation.interface.js';
import { QuoteLineRequest } from './interfaces/quote-line-request.interface.js';
import { QuoteRequest } from './interfaces/quote-request.interface.js';
import { RangeLinePrice } from './interfaces/range-line-price.interface.js';
import { RuleCoverage } from './interfaces/rule-coverage.interface.js';
import { SegmentPrice } from './interfaces/segment-price.interface.js';
import { StaffPriceLayer } from './interfaces/staff-price-layer.interface.js';
import { PricedUnit } from './interfaces/priced-unit.interface.js';
import { VisitQuote } from './interfaces/visit-quote.interface.js';
import { VisitTime } from './interfaces/visit-time.interface.js';

const MINUTES_PER_DAY = 1440;
const ROUNDING_TITLE = 'Округление';
const FULL_PERCENT_BP = 10000;
const MILLI = 1000;

/**
 * Prices of one location, indexed once (docs/pricing-plan.md 2.1, 2.2, 2.5, 3.2, 5.2). Pure:
 * no clock, no database. Build one per request and reuse it for every slot. The caller
 * validates that requests match the snapshot (PricingFacade).
 *
 * Discounts (docs/pricing-stage4-api.md) need a quote context: candidates are the promotions
 * whose schedule, targets and conditions hold, plus the client discount; the biggest discount
 * in money wins (on a tie the client discount, then the earlier promotion). The discounted
 * price is rounded down to the location step, never below 0.
 *
 * Scheduled price changes (docs/pricing-stage6-api.md) are read by date: a visit is priced
 * with the catalog prices of its local date, "today" (the location day, given by the
 * caller) when there is no visit.
 *
 * Product lines (docs/pricing-stage7-api.md) get the retail price of their date, then one best
 * discount on the line total (promotions with product targets, or the client discount on
 * products), then a custom price. Surcharges, levels and personal prices never reach them.
 */
export class PriceBook {
  private readonly services: Map<string, PricingServiceEntry>;
  private readonly bundles: Map<string, PricingBundleEntry>;
  private readonly levels: Map<string, PricingLevelEntry>;
  private readonly staff: Map<string, PricingStaffEntry>;
  private readonly products: Map<string, PricingProductEntry>;
  private readonly rules: CompiledRuleSet;
  private readonly promotions: CompiledRuleSet;
  private readonly roundingStep: number;
  private readonly timeline: PriceTimeline;
  private readonly timezone: string;
  /** Every interval edge of every rule, ascending: where an hourly line is cut. */
  private readonly edges: readonly number[];

  /** `today` is the location's local date (YYYY-MM-DD); the engine has no clock. */
  constructor(
    snapshot: PricingSnapshot,
    readonly today: string,
  ) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today))
      throw new RangeError(`Invalid today ${today}`);
    this.timeline = new PriceTimeline(snapshot.priceChanges);
    this.services = new Map(snapshot.services.map((item) => [item.id, item]));
    this.bundles = new Map(snapshot.bundles.map((item) => [item.id, item]));
    this.levels = new Map(snapshot.levels.map((item) => [item.id, item]));
    this.staff = new Map(snapshot.staff.map((item) => [item.id, item]));
    this.products = new Map(
      snapshot.products.map((item) => [item.productLocationId, item]),
    );
    this.rules = RuleCompiler.compile(
      snapshot.rules.filter((rule) => rule.kind === PriceRuleKind.SURCHARGE),
    );
    this.promotions = RuleCompiler.compile(
      snapshot.rules.filter((rule) => rule.kind === PriceRuleKind.PROMOTION),
    );
    if (
      !Number.isSafeInteger(snapshot.roundingStep) ||
      snapshot.roundingStep < 1
    )
      throw new RangeError(`Invalid rounding step ${snapshot.roundingStep}`);
    this.roundingStep = snapshot.roundingStep;
    this.timezone = snapshot.timezone;
    this.edges = [
      ...new Set(
        [...this.rules.rules, ...this.promotions.rules].flatMap(
          (rule) => rule.breakpoints,
        ),
      ),
    ].sort((a, b) => a - b);
  }

  hasService(serviceId: string): boolean {
    return this.services.has(serviceId);
  }

  /** An hourly (RANGE) service: its prices are per hour (docs/resources-rental-tech.md, 5). */
  isHourly(serviceId: string): boolean {
    return this.requireService(serviceId).hourly;
  }

  /** The extra for `people` on a line of the service, minor units: per hour (RANGE) or per visit (FIXED). */
  guestExtra(serviceId: string, people: number): number {
    return GuestExtraCalculator.of(this.requireService(serviceId), people)?.amount ?? 0;
  }

  /** The moments of a line of `minutes` from a local start in the location zone. */
  spanAt(start: VisitTime, minutes: number): LineSpan {
    const startMs = TimeUtils.localToUtc(
      `${start.date}T${TimeUtils.minutesToHHmm(start.minute)}:00`,
      this.timezone,
    ).getTime();
    return { startMs, endMs: startMs + minutes * 60_000 };
  }

  bundle(bundleId: string): PricingBundleEntry | undefined {
    return this.bundles.get(bundleId);
  }

  /** The location sells this product (retail price set, for sale). */
  hasProduct(productLocationId: string): boolean {
    return this.products.has(productLocationId);
  }

  product(productLocationId: string): PricingProductEntry | undefined {
    return this.products.get(productLocationId);
  }

  /** Retail price of a product on a local date (scheduled changes included), minor units. */
  productPriceAt(productLocationId: string, date: string): number {
    const product = this.requireProduct(productLocationId);
    return (
      this.timeline.resolve(
        productKey(productLocationId),
        date,
        product.retailPrice,
      ) ?? product.retailPrice
    );
  }

  /**
   * Product lines of one visit order or sale (docs/pricing-stage7-api.md). Each line: the
   * retail price of time.date, the list line total (quantity x price, half up), one best
   * discount on the line (rounded down to the location step, never below 0), or a custom
   * price without candidates. A promotion minimum compares otherListTotal plus every line
   * list total of the request.
   */
  quoteProducts(request: ProductQuoteRequest): ProductsQuote {
    const visitListTotal =
      request.otherListTotal +
      request.lines.reduce(
        (sum, line) => sum + this.listLineTotal(line, request.time.date),
        0,
      );
    const lines = request.lines.map((line, index) =>
      this.productLine(line, index, request, visitListTotal),
    );
    const quote: ProductsQuote = {
      lines,
      listTotal: lines.reduce((sum, line) => sum + line.listLineTotal, 0),
      discountTotal: lines.reduce((sum, line) => sum + line.discountTotal, 0),
      total: lines.reduce((sum, line) => sum + line.lineTotal, 0),
      promoCode: null,
    };
    quote.promoCode = this.productPromoCodeResult(request, quote);
    return quote;
  }

  /**
   * One product line and every promotion that did not reach it, with the first failed check
   * (schedule, targets, own conditions; LESS_BENEFICIAL when it holds but lost). Surcharges
   * never reach products and are not listed. Without a context nothing is explained.
   */
  explainProduct(
    line: ProductQuoteLineRequest,
    time: VisitTime,
    context: QuoteContext | null,
    otherListTotal: number,
  ): ProductExplanation {
    const request: ProductQuoteRequest = {
      lines: [line],
      time,
      context,
      otherListTotal,
    };
    const quote = this.quoteProducts(request);
    if (context === null) return { quote, notApplied: [] };
    const quoted = quote.lines[0];
    const eligible = new Set(
      quoted.eligible
        .map((candidate) => candidate.ruleId)
        .filter((id): id is string => id !== null),
    );
    const notApplied: PriceRuleNotApplied[] = [];
    for (const rule of this.promotions.rules) {
      if (quoted.discount?.ruleId === rule.id) continue;
      const reason = eligible.has(rule.id)
        ? PriceRuleSkipReason.LESS_BENEFICIAL
        : (this.productPromotionReason(rule, request, quote) ??
          PriceRuleSkipReason.LESS_BENEFICIAL);
      notApplied.push({
        ruleId: rule.id,
        kind: PriceRuleKind.PROMOTION,
        name: rule.name,
        reason,
      });
    }
    return { quote, notApplied };
  }

  /** Promotions that are not archived (enabled or not), in display order. */
  promotionRules(): readonly CompiledRule[] {
    return this.promotions.rules;
  }

  /**
   * Price of a separate service with this staff member: personal price ?? level price ??
   * base price. No staff member (not chosen yet) costs the base price.
   */
  staffPrice(
    serviceId: string,
    staffId: string | null,
    date: string = this.today,
  ): number {
    return this.staffLayer(serviceId, staffId, date).price;
  }

  /** Catalog base price of a service on a local date (scheduled changes included). */
  basePriceAt(serviceId: string, date: string): number {
    const service = this.requireService(serviceId);
    return (
      this.timeline.resolve(baseKey(serviceId), date, service.price) ??
      service.price
    );
  }

  /** Price of a FIXED bundle on a local date; null for a SUM bundle (no price of its own). */
  fixedPriceAt(bundleId: string, date: string): number | null {
    const bundle = this.requireBundle(bundleId);
    if (bundle.pricingMode !== BundlePricingMode.FIXED) return null;
    return this.timeline.resolve(bundleKey(bundleId), date, bundle.fixedPrice);
  }

  /**
   * Cache key of the staff price over these dates: the price on the first date and on every
   * date a change reaches inside them, joined by ",". Staff members with the same price
   * in the whole window share a key.
   */
  staffPriceKey(
    serviceId: string,
    staffId: string | null,
    dates: readonly string[],
  ): string {
    if (dates.length === 0) return String(this.staffPrice(serviceId, staffId));
    const sorted = [...dates].sort();
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const staff = staffId === null ? undefined : this.staff.get(staffId);
    const keys = [baseKey(serviceId)];
    if (staff) {
      keys.push(staffKey(serviceId, staff.id));
      if (staff.levelId) keys.push(levelKey(serviceId, staff.levelId));
    }
    const starts = new Set<string>([first]);
    for (const key of keys)
      for (const date of this.timeline.changeDates(key, first, last))
        starts.add(date);
    return [...starts]
      .sort()
      .map((date) => this.staffPrice(serviceId, staffId, date))
      .join(',');
  }

  /**
   * Price a staff member gives a line, for ranking "any staff" candidates. A FIXED bundle
   * is one package: every staff member costs the same, so the price is 0 for all.
   * Without a context surcharges are left out on purpose: they depend only on the visit
   * start and the service, so the same rules reach every candidate at a given time, and
   * ranking by staff price stays correct. With a context and a visit, a discount may depend
   * on the staff member (promotions limited to staff), so the line is priced alone at that
   * start and its discounted price is returned; a promotion minimum then sees the line alone.
   * An hourly line is priced over `length` (its span, or its minutes from the visit start);
   * without a context it ranks by the price of an hour, the same for every start.
   */
  candidatePrice(
    serviceId: string,
    staffId: string,
    bundleId: string | null,
    visit: VisitTime | null = null,
    context: QuoteContext | null = null,
    length: Pick<QuoteLineRequest, 'span' | 'minutes'> = {},
  ): number {
    if (this.isFixedBundle(bundleId)) return 0;
    if (context === null || visit === null)
      return this.staffPrice(serviceId, staffId, visit?.date ?? this.today);
    return this.quote({
      bundleId,
      lines: [{ serviceId, staffId, customPrice: null, ...length }],
      visit,
      context: { ...context, choice: undefined, abonementChoice: undefined },
    }).lines[0].chargedPrice;
  }

  /**
   * The price of an hour of an hourly line where it starts, minor units: the hour of its staff member, the guests over
   * the included ones and the surcharges of that moment, rounded as the week map rounds the price of an hour. No
   * promotions. Null for a FIXED line and for a line without a time.
   */
  hourRateAt(line: QuoteLineRequest, bundleId: string | null, visit: VisitTime): number | null {
    const service = this.requireService(line.serviceId);
    const first = this.lineSegments(service, line, visit, visit.date, false)?.[0];
    if (!first || first.startMinute === null) return null;
    const start = { date: first.day.date, minute: first.startMinute };
    return this.separateLine(
      line,
      bundleId,
      this.rules.activeAt(start),
      start.date,
      start,
      true,
    ).listPrice;
  }

  /** Price layers of a visit: staff price, surcharges by the visit start, rounding, discount. */
  quote(request: QuoteRequest): VisitQuote {
    return this.price(request, this.activeRules(request));
  }

  /**
   * The quote and every rule that did not reach it, with the first failed check in the
   * order of PriceRuleSkipReason. Promotions are listed only with a context; one that
   * applies to a line but lost to a bigger discount is LESS_BENEFICIAL. No visit time:
   * nothing to explain, notApplied is empty.
   */
  explain(request: QuoteRequest): QuoteExplanation {
    const active = this.activeRules(request);
    const quote = this.price(request, active);
    const visit = request.visit;
    const date = visit?.date ?? this.today;
    const segments = request.lines.map((line) => {
      const range = this.lineRange(
        line,
        this.lineBundleId(request, line),
        visit,
        date,
      );
      return range === null ? null : range.segments.map(pricedSegment);
    });
    if (visit === null) return { quote, notApplied: [], segments };

    const units = this.pricedUnits(request);
    const contexts = units.map((unit) => unit.context);
    const applied = new Set<string>();
    for (const unit of units)
      if (unit.range === null)
        for (const rule of this.applicable(active, unit.context))
          applied.add(rule.id);
      else
        for (const { surcharges } of unit.range.segments)
          for (const rule of surcharges) applied.add(rule.id);

    const notApplied: PriceRuleNotApplied[] = [];
    for (const rule of this.rules.rules) {
      if (applied.has(rule.id)) continue;
      const reason =
        this.unitsTimeReason(rule, units, visit) ??
        this.targetReason(rule, contexts) ??
        PriceRuleSkipReason.OVERRIDDEN_BY_HOLIDAY;
      notApplied.push({
        ruleId: rule.id,
        kind: PriceRuleKind.SURCHARGE,
        name: rule.name,
        reason,
      });
    }

    const context = request.context ?? null;
    if (context === null) return { quote, notApplied, segments };
    const discounted = new Set<string>();
    const eligible = new Set<string>();
    for (const line of quote.lines) {
      if (line.discount?.ruleId) discounted.add(line.discount.ruleId);
      for (const candidate of line.eligible)
        if (candidate.ruleId !== null) eligible.add(candidate.ruleId);
    }
    for (const rule of this.promotions.rules) {
      if (discounted.has(rule.id)) continue;
      // A promotion that holds but reached no line lost to another discount or a custom price.
      const reason = eligible.has(rule.id)
        ? PriceRuleSkipReason.LESS_BENEFICIAL
        : (this.promotionReason(rule, request, quote, visit, context) ??
          PriceRuleSkipReason.LESS_BENEFICIAL);
      notApplied.push({
        ruleId: rule.id,
        kind: PriceRuleKind.PROMOTION,
        name: rule.name,
        reason,
      });
    }
    return { quote, notApplied, segments };
  }

  /**
   * Lowest and highest visit total over these local dates, for "from - to" prices. On each
   * date the day is cut at the interval edges of the rules that reach the scope there
   * (surcharges, and promotions when the scope has a context), and a visit starting at
   * each cut is priced. Shifts and busy time are not considered; the visit start in UTC is
   * not known, so lead time conditions do not hold. No dates: the price without rules.
   *
   * An hourly line without minutes gives the price of an hour at each cut («от» of the booking
   * page); with minutes, a line of that length from every start where its price may change.
   */
  priceRange(scope: PriceScope, dates: readonly string[]): PriceRange {
    const request = this.scopeRequest(scope);
    if (this.lengths(request).length > 0)
      return this.lengthRange(request, dates);
    const todayFlat = this.price(request, [], this.today, true).total;
    const relevant = this.relevantRules(request);
    // Without scheduled changes the price without rules is the same on every date.
    const flatCache = new Map<string, number>();
    const flatOn = (date: string): number => {
      if (this.timeline.isEmpty) return todayFlat;
      let value = flatCache.get(date);
      if (value === undefined) {
        value = this.price(request, [], date, true).total;
        flatCache.set(date, value);
      }
      return value;
    };
    if (dates.length === 0) return { min: todayFlat, max: todayFlat };
    if (relevant.size === 0 && this.timeline.isEmpty)
      return { min: todayFlat, max: todayFlat };

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const date of dates) {
      const { surcharges, edges } = this.dayRules(date, relevant);
      if (edges.length === 0) {
        const flat = flatOn(date);
        min = Math.min(min, flat);
        max = Math.max(max, flat);
        continue;
      }
      for (const start of this.segmentStarts(edges)) {
        const { total } = this.price(
          { ...request, visit: { date, minute: start } },
          this.coveringAt(surcharges, start),
          date,
          true,
        );
        min = Math.min(min, total);
        max = Math.max(max, total);
      }
    }
    return { min, max };
  }

  /** Minutes of the hourly lines of a request that carry them. */
  private lengths(request: QuoteRequest): number[] {
    return request.lines.flatMap((line) =>
      line.minutes !== undefined && this.requireService(line.serviceId).hourly
        ? [line.minutes]
        : [],
    );
  }

  /**
   * priceRange of a request with hourly lines of a known length: a line's price changes when its
   * start or its end crosses a rule edge, so it is priced from every such start of each date.
   */
  private lengthRange(
    request: QuoteRequest,
    dates: readonly string[],
  ): PriceRange {
    const relevant = this.relevantRules(request);
    const untimed = (): PriceRange => {
      const { total } = this.price(request, [], this.today);
      return { min: total, max: total };
    };
    if (dates.length === 0) return untimed();
    if (relevant.size === 0 && this.timeline.isEmpty) return untimed();
    const lengths = this.lengths(request);
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const date of dates) {
      const today = this.segmentStarts(this.dayRules(date, relevant).edges);
      const next = this.segmentStarts(
        this.dayRules(TimeUtils.addDaysStr(date, 1), relevant).edges,
      ).map((edge) => edge + MINUTES_PER_DAY);
      const starts = new Set(today);
      for (const length of lengths)
        for (const edge of [...today, ...next]) {
          const start = edge - length;
          if (start >= 0 && start < MINUTES_PER_DAY) starts.add(start);
        }
      for (const minute of starts) {
        const visit = { date, minute };
        const { total } = this.price(
          { ...request, visit },
          this.rules.activeAt(visit),
          date,
        );
        min = Math.min(min, total);
        max = Math.max(max, total);
      }
    }
    return { min, max };
  }

  /**
   * Parts of a local day (0-1440) where a visit of this scope costs the same, for the week
   * map. Adjacent parts with equal line layers are merged. An hourly line gives the price of
   * an hour.
   */
  daySegments(scope: PriceScope, date: string): DaySegment[] {
    const request = this.scopeRequest(scope);
    const relevant = this.relevantRules(request);
    const { surcharges, edges } = this.dayRules(date, relevant);
    const starts = this.segmentStarts(edges);
    const withVisit = request.context !== null;

    const segments: DaySegment[] = [];
    let previousKey = '';
    starts.forEach((startMinute, index) => {
      const endMinute = starts[index + 1] ?? MINUTES_PER_DAY;
      const quote = this.price(
        withVisit
          ? { ...request, visit: { date, minute: startMinute } }
          : request,
        this.coveringAt(surcharges, startMinute),
        date,
        true,
      );
      const key = JSON.stringify(
        quote.lines.map((line) => [
          line.listPrice,
          line.total,
          line.adjustments,
        ]),
      );
      const last = segments[segments.length - 1];
      if (last && key === previousKey) last.endMinute = endMinute;
      else segments.push({ startMinute, endMinute, quote });
      previousKey = key;
    });
    return segments;
  }

  /** A scope as a request without a visit; its context does not know the visit start. */
  private scopeRequest(scope: PriceScope): QuoteRequest {
    const context = scope.context ?? null;
    return {
      ...scope,
      visit: null,
      context: context === null ? null : { ...context, visitStartMs: null },
    };
  }

  /** Relevant surcharges of a date, and every relevant rule whose edges cut that day. */
  private dayRules(
    date: string,
    relevant: ReadonlySet<CompiledRule>,
  ): { surcharges: CompiledRule[]; edges: CompiledRule[] } {
    const surcharges = this.rules
      .onDate(date)
      .rules.filter((rule) => relevant.has(rule));
    const promotions = this.promotions
      .onDate(date)
      .rules.filter((rule) => relevant.has(rule));
    return { surcharges, edges: [...surcharges, ...promotions] };
  }

  private activeRules(request: QuoteRequest): CompiledRule[] {
    return request.visit === null ? [] : this.rules.activeAt(request.visit);
  }

  /**
   * Prices a request with the catalog prices of `date` (default: the visit date or today).
   * `active` are the surcharges of a FIXED line (by the visit start); an hourly line finds the
   * rules of each segment itself. `hourRate`: an hourly line costs one hour by `active`, as on
   * the week map and in «от» prices.
   */
  private price(
    request: QuoteRequest,
    active: readonly CompiledRule[],
    date: string = request.visit?.date ?? this.today,
    hourRate = false,
  ): VisitQuote {
    if (request.bundleId !== null) this.requireBundle(request.bundleId);
    const lines = this.isFixedBundle(request.bundleId)
      ? this.fixedBundleVisitLines(request, active, date, hourRate)
      : this.separateLines(request, active, date, hourRate);
    const quote: VisitQuote = {
      lines,
      listTotal: lines.reduce((sum, line) => sum + line.listPrice, 0),
      discountTotal: lines.reduce(
        (sum, line) =>
          line.customPrice === null ? sum + line.discountTotal : sum,
        0,
      ),
      total: lines.reduce((sum, line) => sum + line.total, 0),
      promoCode: null,
    };
    quote.promoCode = this.promoCodeResult(request, quote);
    return quote;
  }

  /**
   * A FIXED bundle visit: the bundle lines as one package, the services added to it on their
   * own; promotion minimums see the list total of the whole visit. Lines keep request order.
   */
  private fixedBundleVisitLines(
    request: QuoteRequest,
    active: readonly CompiledRule[],
    date: string,
    hourRate: boolean,
  ): LineQuote[] {
    const outside = request.lines.map((line) => line.outsideBundle === true);
    if (!outside.includes(true))
      return this.fixedBundleLines(request, active, date);
    const bundlePart = this.subRequest(request, (index) => !outside[index]);
    const outsidePart = this.subRequest(request, (index) => outside[index]);
    const outsideListTotal = outsidePart.request.lines.reduce(
      (sum, line) =>
        sum +
        this.separateLine(
          line,
          null,
          active,
          date,
          outsidePart.request.visit,
          hourRate,
        ).listPrice,
      0,
    );
    const bundleLines = this.fixedBundleLines(
      bundlePart.request,
      active,
      date,
      outsideListTotal,
    );
    const outsideLines = this.separateLines(
      outsidePart.request,
      active,
      date,
      hourRate,
      bundleLines.reduce((sum, line) => sum + line.listPrice, 0),
    );
    const lines: LineQuote[] = new Array<LineQuote>(request.lines.length);
    bundlePart.indexes.forEach((index, k) => (lines[index] = bundleLines[k]));
    outsidePart.indexes.forEach((index, k) => (lines[index] = outsideLines[k]));
    return lines;
  }

  /** The lines a filter keeps, with the per-line picks of the context renumbered. */
  private subRequest(
    request: QuoteRequest,
    keep: (index: number) => boolean,
  ): { request: QuoteRequest; indexes: number[] } {
    const indexes = request.lines
      .map((_, index) => index)
      .filter((index) => keep(index));
    const context = request.context ?? null;
    const renumber = <T>(
      picks: Record<number, T> | undefined,
    ): Record<number, T> | undefined => {
      if (picks === undefined) return undefined;
      const result: Record<number, T> = {};
      indexes.forEach((index, k) => {
        if (picks[index] !== undefined) result[k] = picks[index];
      });
      return result;
    };
    return {
      indexes,
      request: {
        ...request,
        lines: indexes.map((index) => request.lines[index]),
        context:
          context === null
            ? null
            : {
                ...context,
                choice: renumber(context.choice),
                abonementChoice: renumber(context.abonementChoice),
              },
      },
    };
  }

  /** The bundle a line is priced in: none for a service added to a bundle visit. */
  private lineBundleId(
    request: QuoteRequest,
    line: QuoteLineRequest,
  ): string | null {
    return line.outsideBundle ? null : request.bundleId;
  }

  /**
   * Separate services or a SUM bundle: each line with its own layers and discount.
   * `otherListTotal` is the list total of the other lines of the visit (a FIXED bundle).
   */
  private separateLines(
    request: QuoteRequest,
    active: readonly CompiledRule[],
    date: string,
    hourRate: boolean,
    otherListTotal = 0,
  ): LineQuote[] {
    const listed = request.lines.map((line) =>
      this.separateLine(
        line,
        this.lineBundleId(request, line),
        active,
        date,
        request.visit,
        hourRate,
      ),
    );
    const context = request.context ?? null;
    const visitListTotal = listed.reduce(
      (sum, item) => sum + item.listPrice,
      otherListTotal,
    );
    const matcher = this.abonementMatcher(context);
    return listed.map((item, index) => {
      const choice = context?.abonementChoice?.[index];
      const match =
        matcher === null
          ? AbonementMatcher.none(choice)
          : matcher.match({
              serviceId: item.line.serviceId,
              levelId: this.levelOf(item.line.staffId),
              date,
              choice,
              hasCustomPrice: item.line.customPrice !== null,
              clientShare: item.line.clientShare !== false,
              hourly: this.requireService(item.line.serviceId).hourly,
            });
      if (match.abonement !== null) return this.abonementLineQuote(item, match);
      if (context === null || item.line.customPrice !== null)
        return this.lineQuote(
          item,
          null,
          { eligible: [], ineligible: [] },
          match,
        );
      const service = this.requireService(item.line.serviceId);
      const options = this.lineDiscounts(
        serviceTargetContext(
          service.id,
          service.categoryId,
          this.lineBundleId(request, item.line),
        ),
        [item.line.staffId],
        item.listPrice,
        visitListTotal,
        request.visit,
        context,
        context.client.servicesDiscountBp === null
          ? null
          : {
              bp: context.client.servicesDiscountBp,
              source: context.client.servicesDiscountSource,
            },
        (rule) => this.servicePromotionPrice(rule, item.listPrice, item.range),
        {
          clientShare: item.line.clientShare !== false,
          serviceMinutes: item.serviceMinutes,
        },
        item.range,
      );
      const chosen = this.choose(options.eligible, context.choice?.[index]);
      return this.lineQuote(
        item,
        chosen === null ? null : { candidate: chosen, amount: chosen.amount },
        options,
        match,
      );
    });
  }

  /** Null without a context or without abonements of the client. */
  private abonementMatcher(
    context: QuoteContext | null,
  ): AbonementMatcher | null {
    const entries = context?.abonements ?? [];
    return entries.length === 0
      ? null
      : new AbonementMatcher(entries, this.levels);
  }

  /** Price level of a staff member; null for the default level or nobody chosen yet. */
  private levelOf(staffId: string | null): string | null {
    return staffId === null ? null : (this.staff.get(staffId)?.levelId ?? null);
  }

  /**
   * A visit paid by an abonement: base, staff and list prices as usual (reports, the staff
   * percentage by the price list), no discount or custom price, and an ABONEMENT layer that
   * takes the whole list price.
   */
  private abonementLineQuote(
    item: ListedLine,
    match: LineAbonementMatch,
  ): LineQuote {
    const abonement = match.abonement as NonNullable<
      LineAbonementMatch['abonement']
    >;
    const layer: PriceAdjustment = {
      kind: PriceAdjustmentKind.ABONEMENT,
      ruleId: null,
      title: abonementLayerTitle(abonement.name),
      publicTitle: ABONEMENT_PUBLIC_TITLE,
      valueType: null,
      value: null,
      amount: item.listPrice === 0 ? 0 : -item.listPrice,
    };
    return {
      serviceId: item.line.serviceId,
      basePrice: item.basePrice,
      staffPrice: item.staffPrice,
      listPrice: item.listPrice,
      discountTotal: item.listPrice,
      chargedPrice: 0,
      customPrice: null,
      total: 0,
      adjustments: [...item.adjustments, layer],
      discount: null,
      eligible: [],
      ineligible: [],
      abonement,
      abonementOptions: match.options,
      abonementChoice: match.choice,
      abonementRejected: null,
    };
  }

  /**
   * A separate service or a SUM bundle line up to its list price: a FIXED line by the rules of
   * the visit start, an hourly line by its segments (or one hour with `hourRate`).
   */
  private separateLine(
    line: QuoteLineRequest,
    bundleId: string | null,
    active: readonly CompiledRule[],
    date: string,
    visit: VisitTime | null,
    hourRate: boolean,
  ): ListedLine {
    const service = this.requireService(line.serviceId);
    const target = serviceTargetContext(
      service.id,
      service.categoryId,
      bundleId,
    );
    const segments = this.lineSegments(service, line, visit, date, hourRate);
    if (segments !== null) return this.rangeLine(line, target, segments);
    const layer = this.staffLayer(line.serviceId, line.staffId, date);
    // Guests: per visit on a FIXED line, per hour for the price of an hour; surcharges see them.
    const guests = GuestExtraCalculator.of(service, line.people);
    const price = layer.price + (guests?.amount ?? 0);
    const surcharges = this.surcharges(active, target, price);
    const raw = price + this.sumOf(surcharges);
    const listPrice = this.listPrice(layer.price, raw);
    return {
      line,
      basePrice: this.basePriceAt(service.id, date),
      staffPrice: layer.price,
      listPrice,
      adjustments: [
        ...(layer.adjustment ? [layer.adjustment] : []),
        ...(guests ? [this.peopleLayer(guests, guests.amount)] : []),
        ...surcharges.filter((adjustment) => adjustment.amount !== 0),
        ...this.roundingAdjustments(listPrice - raw),
      ],
      range: null,
      serviceMinutes: service.hourly ? null : service.durationMinutes,
    };
  }

  /**
   * Segments of an hourly line (docs/resources-rental-tech.md, 5.2): its span; else its minutes
   * (the default length) from the visit start; without a visit one segment no rule covers. Null
   * for a FIXED line and for the price of an hour.
   */
  private lineSegments(
    service: PricingServiceEntry,
    line: QuoteLineRequest,
    visit: VisitTime | null,
    date: string,
    hourRate: boolean,
  ): LineSegment[] | null {
    if (!service.hourly || hourRate) return null;
    if (line.span)
      return LineSegmentsCalculator.fromSpan(
        line.span,
        this.timezone,
        this.edges,
      );
    const minutes = line.minutes ?? service.durationMinutes;
    if (visit !== null)
      return LineSegmentsCalculator.fromLocal(visit, minutes, this.edges);
    return [{ day: CalendarDayParser.parse(date), startMinute: null, minutes }];
  }

  /** The segments of an hourly line, null for a FIXED one (rules go by the visit start). */
  private lineRange(
    line: QuoteLineRequest,
    bundleId: string | null,
    visit: VisitTime | null,
    date: string,
  ): RangeLinePrice | null {
    const service = this.requireService(line.serviceId);
    const segments = this.lineSegments(service, line, visit, date, false);
    if (segments === null) return null;
    return this.rangeLine(
      line,
      serviceTargetContext(service.id, service.categoryId, bundleId),
      segments,
    ).range;
  }

  /**
   * An hourly line priced by segments (docs/resources-rental-tech.md, 5.2): on each segment the
   * hour price of the staff member plus the guests over the included ones (section 6), and the
   * surcharges active there (a percent of that hour price, an amount per hour), summed exactly
   * and rounded once, half up. basePrice, staffPrice and listPrice before the step are each
   * rounded once; the guests and the surcharges split listPrice - staffPrice by the largest
   * remainder, so the layers add up to listPrice exactly. The step rounds the line only when a
   * rule or the guests changed its price, as on a FIXED line.
   */
  private rangeLine(
    line: QuoteLineRequest,
    target: RuleTargetContext,
    segments: readonly LineSegment[],
  ): ListedLine {
    const serviceId = line.serviceId;
    const guests = GuestExtraCalculator.of(
      this.requireService(serviceId),
      line.people,
    );
    const extraHourPrice = guests?.amount ?? 0;
    let layer: PriceAdjustment | null = null;
    let baseUnits = 0n;
    let staffUnits = 0n;
    let peopleUnits = 0n;
    const priced = segments.map((segment): SegmentPrice => {
      const date = segment.day.date;
      const staff = this.staffLayer(serviceId, line.staffId, date);
      layer ??= staff.adjustment;
      const baseHourPrice = this.basePriceAt(serviceId, date);
      const minutes = BigInt(segment.minutes);
      const hour = BigInt(staff.price + extraHourPrice);
      const surcharges = this.applicable(
        this.rules
          .onDate(date)
          .rules.filter((rule) => this.coversSegment(rule, segment)),
        target,
      );
      const surchargeUnits = surcharges.map(
        (rule) =>
          (rule.valueType === PriceValueType.PERCENT
            ? hour * BigInt(rule.value)
            : BigInt(rule.value) * RANGE_BP) * minutes,
      );
      const units =
        hour * RANGE_BP * minutes +
        surchargeUnits.reduce((sum, value) => sum + value, 0n);
      baseUnits += BigInt(baseHourPrice) * RANGE_BP * minutes;
      staffUnits += BigInt(staff.price) * RANGE_BP * minutes;
      peopleUnits += BigInt(extraHourPrice) * RANGE_BP * minutes;
      return {
        segment,
        baseHourPrice,
        hourPrice: staff.price,
        extraHourPrice,
        surcharges,
        surchargeUnits,
        units,
      };
    });
    const basePrice = RangeUnitsCalculator.toMinor(baseUnits);
    const staffPrice = RangeUnitsCalculator.toMinor(staffUnits);
    const listBeforeStep = RangeUnitsCalculator.toMinor(
      priced.reduce((sum, item) => sum + item.units, 0n),
    );
    const byRule = new Map<CompiledRule, bigint>();
    for (const rule of this.rules.rules) {
      let units: bigint | null = null;
      for (const item of priced)
        item.surcharges.forEach((applied, index) => {
          if (applied === rule)
            units = (units ?? 0n) + item.surchargeUnits[index];
        });
      if (units !== null) byRule.set(rule, units);
    }
    const rules = [...byRule.keys()];
    // The first part is the guests, then each surcharge.
    const [peopleAmount, ...amounts] = RangeUnitsCalculator.split(
      listBeforeStep - staffPrice,
      [peopleUnits, ...byRule.values()],
    );
    const listPrice = this.listPrice(staffPrice, listBeforeStep);
    const staffAdjustment: PriceAdjustment | null =
      layer === null || staffPrice === basePrice
        ? null
        : { ...(layer as PriceAdjustment), amount: staffPrice - basePrice };
    return {
      line,
      basePrice,
      staffPrice,
      listPrice,
      adjustments: [
        ...(staffAdjustment ? [staffAdjustment] : []),
        ...(guests && peopleAmount !== 0
          ? [this.peopleLayer(guests, peopleAmount)]
          : []),
        ...rules
          .map((rule, index) => this.surchargeLayer(rule, amounts[index]))
          .filter((adjustment) => adjustment.amount !== 0),
        ...this.roundingAdjustments(listPrice - listBeforeStep),
      ],
      range: {
        segments: priced,
        minutes: segments.reduce((sum, segment) => sum + segment.minutes, 0),
        listBeforeStep,
      },
      serviceMinutes: segments.reduce(
        (sum, segment) => sum + segment.minutes,
        0,
      ),
    };
  }

  /** The rule covers this segment by its time conditions (enabled, dates, interval). */
  private coversSegment(rule: CompiledRule, segment: LineSegment): boolean {
    return (
      segment.startMinute !== null &&
      rule.coversDay(segment.day) &&
      rule.coversMinute(segment.startMinute)
    );
  }

  /**
   * The segments of an hourly line a rule covers (docs/resources-rental-tech.md, 5.2, 6) and
   * their price with every surcharge, half up: the whole line costs listPrice before the step.
   * Surcharges, promotion candidates, «Проверка цены», the promo code and every reason read
   * the time of an hourly line through it.
   */
  private coverage(rule: CompiledRule, range: RangeLinePrice): RuleCoverage {
    const segments = range.segments.filter(({ segment }) =>
      this.coversSegment(rule, segment),
    );
    const price =
      segments.length === range.segments.length
        ? range.listBeforeStep
        : RangeUnitsCalculator.toMinor(
            segments.reduce((sum, item) => sum + item.units, 0n),
          );
    return {
      segments,
      minutes: segments.reduce((sum, item) => sum + item.segment.minutes, 0),
      price,
    };
  }

  /** Null when the rule covers some segment; else why it misses the first one. */
  private rangeTimeReason(
    rule: CompiledRule,
    range: RangeLinePrice,
  ): PriceRuleSkipReason | null {
    if (this.coverage(rule, range).minutes > 0) return null;
    const { segment } = range.segments[0];
    return segment.startMinute === null
      ? PriceRuleSkipReason.OUT_OF_INTERVAL
      : rule.timeReason(segment.day, segment.startMinute);
  }

  /**
   * Charged price of a service line by a promotion, before the step. An hourly line takes the
   * discount from the covered segments: a percent of their price, an amount per covered hour.
   */
  private servicePromotionPrice(
    rule: CompiledRule,
    listPrice: number,
    range: RangeLinePrice | null,
  ): number {
    if (range === null)
      return rule.valueType === PriceValueType.PERCENT
        ? listPrice - RoundingCalculator.percent(listPrice, rule.value)
        : listPrice - rule.value;
    const covered = this.coverage(rule, range);
    return (
      listPrice -
      (rule.valueType === PriceValueType.PERCENT
        ? RoundingCalculator.percent(covered.price, rule.value)
        : RangeUnitsCalculator.perHour(rule.value, covered.minutes))
    );
  }

  /**
   * A FIXED bundle is one package: surcharges and rounding apply to the bundle price, then
   * every layer is split across the lines in proportion to their catalog prices
   * (BundleAllocationCalculator). The bundle price and each surcharge are allocated on
   * their own. Without rounding a line's list price is the sum of its shares; when
   * rounding moved the bundle price, line list prices are an allocation of the rounded
   * bundle price and a line's rounding share is what closes its gap. Either way each
   * line's layers add up to its list price and the lines add up to every bundle layer.
   * The discount is chosen for the package (its list price, BUNDLE targets or "all", the
   * staff of every line, the first choice given) and split in proportion to the line list
   * prices, so no share exceeds its line.
   */
  private fixedBundleLines(
    request: QuoteRequest,
    active: readonly CompiledRule[],
    date: string,
    otherListTotal = 0,
  ): LineQuote[] {
    const bundle = this.requireBundle(request.bundleId as string);
    const fixedPrice = this.fixedPriceAt(bundle.id, date);
    if (fixedPrice === null)
      throw new Error(`Fixed bundle ${bundle.id} has no price`);
    const weights = request.lines.map((line) =>
      this.basePriceAt(line.serviceId, date),
    );
    const basePrices = BundleAllocationCalculator.allocate(fixedPrice, weights);

    const surcharges = this.surcharges(
      active,
      serviceTargetContext(null, null, bundle.id),
      fixedPrice,
    );
    const raw = fixedPrice + this.sumOf(surcharges);
    const bundleList = this.listPrice(fixedPrice, raw);
    const surchargeShares = surcharges.map((adjustment) =>
      BundleAllocationCalculator.allocate(adjustment.amount, weights),
    );
    const listPrices =
      bundleList === raw
        ? basePrices.map(
            (basePrice, index) =>
              basePrice +
              surchargeShares.reduce((sum, shares) => sum + shares[index], 0),
          )
        : BundleAllocationCalculator.allocate(bundleList, weights);

    const listed: ListedLine[] = request.lines.map((line, index) => {
      const basePrice = basePrices[index];
      const lineSurcharges = surcharges
        .map((adjustment, k) => ({
          ...adjustment,
          amount: surchargeShares[k][index],
        }))
        .filter((adjustment) => adjustment.amount !== 0);
      const rounding =
        listPrices[index] - basePrice - this.sumOf(lineSurcharges);
      return {
        line,
        basePrice,
        staffPrice: basePrice,
        listPrice: listPrices[index],
        adjustments: [...lineSurcharges, ...this.roundingAdjustments(rounding)],
        range: null,
        serviceMinutes: this.requireService(line.serviceId).durationMinutes,
      };
    });

    const context = request.context ?? null;
    const none: LineDiscountOptions = { eligible: [], ineligible: [] };
    // A package price cannot be split by line: a fixed-price bundle never goes by an abonement.
    const noAbonement = (index: number) =>
      AbonementMatcher.none(context?.abonementChoice?.[index]);
    if (context === null)
      return listed.map((item, index) =>
        this.lineQuote(item, null, none, noAbonement(index)),
      );
    const options = this.lineDiscounts(
      serviceTargetContext(null, null, bundle.id),
      request.lines.map((line) => line.staffId),
      bundleList,
      bundleList + otherListTotal,
      request.visit,
      context,
      context.client.servicesDiscountBp === null
        ? null
        : {
            bp: context.client.servicesDiscountBp,
            source: context.client.servicesDiscountSource,
          },
      (rule) => this.servicePromotionPrice(rule, bundleList, null),
      {
        // The package discount is shared by every line: promotions by client need all of them own.
        clientShare: request.lines.every((line) => line.clientShare !== false),
        serviceMinutes: this.packageMinutes(request.lines),
      },
    );
    const choice = request.lines
      .map((_, index) => context.choice?.[index])
      .find((item) => item !== undefined);
    const chosen = this.choose(options.eligible, choice);
    const shares =
      chosen === null || chosen.amount === 0
        ? null
        : BundleAllocationCalculator.allocate(chosen.amount, listPrices);
    return listed.map((item, index) =>
      this.lineQuote(
        item,
        chosen === null || shares === null
          ? null
          : { candidate: chosen, amount: shares[index] },
        options,
        noAbonement(index),
      ),
    );
  }

  private lineQuote(
    item: ListedLine,
    discount: LineDiscount | null,
    options: LineDiscountOptions,
    match: LineAbonementMatch,
  ): LineQuote {
    const { line, listPrice } = item;
    const custom = line.customPrice !== null;
    const applied =
      !custom && discount !== null && discount.amount > 0 ? discount : null;
    const adjustment: PriceAdjustment | null =
      applied === null
        ? null
        : {
            kind: applied.candidate.kind,
            ruleId: applied.candidate.ruleId,
            title: applied.candidate.title,
            publicTitle: applied.candidate.publicTitle,
            valueType: applied.candidate.valueType,
            value: applied.candidate.value,
            amount: -applied.amount,
          };
    const discountTotal = applied?.amount ?? 0;
    const chargedPrice = listPrice - discountTotal;
    return {
      serviceId: line.serviceId,
      basePrice: item.basePrice,
      staffPrice: item.staffPrice,
      listPrice,
      discountTotal,
      chargedPrice,
      customPrice: line.customPrice,
      total: line.customPrice ?? chargedPrice,
      adjustments:
        adjustment === null
          ? item.adjustments
          : [...item.adjustments, adjustment],
      discount: adjustment,
      eligible: custom ? [] : options.eligible,
      ineligible: custom ? [] : options.ineligible,
      abonement: null,
      abonementOptions: match.options,
      abonementChoice: match.choice,
      abonementRejected: match.rejected,
    };
  }

  /**
   * Discounts that apply to a line, best first, and the enabled promotions that target it
   * but do not apply. Promotions need a visit time; the client discount does not.
   * `promotionPrice` gives the price after a promotion, before the step (a service takes an
   * AMOUNT once, a product line per piece or once per line, an hourly line by coverage). An
   * hourly line (`range`) meets the schedule of a promotion when the promotion covers a segment.
   */
  private lineDiscounts(
    target: RuleTargetContext,
    staffIds: readonly (string | null)[],
    listPrice: number,
    visitListTotal: number,
    visit: VisitTime | null,
    context: QuoteContext,
    clientDiscount: { bp: number; source: ClientDiscountSource | null } | null,
    promotionPrice: (rule: CompiledRule) => number,
    facts: Pick<PromotionCheck, 'noVisit' | 'clientShare' | 'serviceMinutes'>,
    range: RangeLinePrice | null = null,
  ): LineDiscountOptions {
    const eligible: DiscountCandidate[] = [];
    const ineligible: PromotionSkip[] = [];
    const { client } = context;
    // A personal discount is the client's own: a guest's line goes without it.
    if (
      client.known &&
      facts.clientShare !== false &&
      clientDiscount !== null &&
      clientDiscount.bp > 0
    ) {
      const titles = clientDiscountTitles(
        clientDiscount.source,
        client.levelName,
      );
      eligible.push(
        this.candidate(
          PriceAdjustmentKind.CLIENT_DISCOUNT,
          null,
          titles.title,
          titles.publicTitle,
          PriceValueType.PERCENT,
          Math.min(clientDiscount.bp, FULL_PERCENT_BP),
          listPrice,
          listPrice -
            RoundingCalculator.percent(
              listPrice,
              Math.min(clientDiscount.bp, FULL_PERCENT_BP),
            ),
        ),
      );
    }
    if (visit !== null && !this.promotions.isEmpty) {
      const { day } = this.promotions.onDate(visit.date);
      const check: PromotionCheck = {
        context,
        day,
        staffIds,
        visitListTotal,
        ...facts,
      };
      for (const rule of this.promotions.rules) {
        const promotion = rule.promotion;
        if (!rule.enabled || promotion === null) continue;
        if (rule.targetReason(target) !== null) continue;
        const reason =
          (range === null
            ? rule.timeReason(day, visit.minute)
            : this.rangeTimeReason(rule, range)) ??
          promotion.conditionReason(check);
        if (reason === null)
          eligible.push(
            this.candidate(
              PriceAdjustmentKind.PROMOTION,
              rule.id,
              rule.name,
              promotion.showAsPromotion ? promotion.publicName : null,
              rule.valueType,
              rule.value,
              listPrice,
              promotionPrice(rule),
            ),
          );
        else ineligible.push({ ruleId: rule.id, title: rule.name, reason });
      }
    }
    // Stable sort: on equal money the client discount (pushed first), then display order.
    eligible.sort((a, b) => b.amount - a.amount);
    return { eligible, ineligible };
  }

  private candidate(
    kind: DiscountCandidate['kind'],
    ruleId: string | null,
    title: string,
    publicTitle: string | null,
    valueType: PriceValueType,
    value: number,
    listPrice: number,
    raw: number,
  ): DiscountCandidate {
    const chargedPrice = Math.min(
      listPrice,
      RoundingCalculator.round(raw, this.roundingStep, RoundingMode.DOWN),
    );
    return {
      kind,
      ruleId,
      title,
      publicTitle,
      valueType,
      value,
      amount: listPrice - chargedPrice,
      chargedPrice,
    };
  }

  private choose(
    eligible: readonly DiscountCandidate[],
    choice: LineDiscountChoice | undefined,
  ): DiscountCandidate | null {
    const best = eligible[0] ?? null;
    // A stored choice whose discount no longer applies falls back to the best one.
    const missing = choice?.fallbackToAuto ? best : null;
    switch (choice?.mode ?? DiscountChoiceMode.AUTO) {
      case DiscountChoiceMode.NONE:
        return null;
      case DiscountChoiceMode.RULE:
        return (
          eligible.find(
            (candidate) =>
              candidate.kind === PriceAdjustmentKind.PROMOTION &&
              candidate.ruleId === choice?.ruleId,
          ) ?? missing
        );
      case DiscountChoiceMode.CLIENT_DISCOUNT:
        return (
          eligible.find(
            (candidate) =>
              candidate.kind === PriceAdjustmentKind.CLIENT_DISCOUNT,
          ) ?? missing
        );
      default:
        return best;
    }
  }

  /**
   * First reason a promotion does not reach a visit: schedule (an hourly line by coverage),
   * then targets (EXCLUDED wins over NOT_TARGETED), then its conditions on the first targeted
   * line, the contact's own one first. Null: it holds (the line may still carry a custom price).
   */
  private promotionReason(
    rule: CompiledRule,
    request: QuoteRequest,
    quote: VisitQuote,
    visit: VisitTime,
    context: QuoteContext,
  ): PriceRuleSkipReason | null {
    const units = this.pricedUnits(request);
    const timeReason = this.unitsTimeReason(rule, units, visit);
    if (timeReason !== null) return timeReason;
    const targetReason = this.targetReason(
      rule,
      units.map((unit) => unit.context),
    );
    if (targetReason !== null) return targetReason;
    // The contact's own line first: promotions by client hold only there.
    const targeted = units.filter(
      (item) => rule.targetReason(item.context) === null,
    );
    const target =
      targeted.find((item) => item.clientShare) ?? targeted[0] ?? units[0];
    return (
      rule.promotion?.conditionReason({
        context,
        day: CalendarDayParser.parse(visit.date),
        staffIds: target.staffIds,
        visitListTotal: quote.listTotal,
        clientShare: target.clientShare,
        serviceMinutes: target.serviceMinutes,
      }) ?? null
    );
  }

  /**
   * Null when the rule meets the schedule on a unit it targets (on any unit when it targets
   * none): a FIXED unit by the visit start, an hourly line by coverage. Else the reason of the
   * first such unit.
   */
  private unitsTimeReason(
    rule: CompiledRule,
    units: readonly PricedUnit[],
    visit: VisitTime,
  ): PriceRuleSkipReason | null {
    const targeted = units.filter(
      (unit) => rule.targetReason(unit.context) === null,
    );
    let first: PriceRuleSkipReason | null = null;
    for (const unit of targeted.length > 0 ? targeted : units) {
      const reason =
        unit.range === null
          ? rule.timeReason(CalendarDayParser.parse(visit.date), visit.minute)
          : this.rangeTimeReason(rule, unit.range);
      if (reason === null) return null;
      first ??= reason;
    }
    return first;
  }

  private promoCodeResult(
    request: QuoteRequest,
    quote: VisitQuote,
  ): PromoCodeResult | null {
    const context = request.context ?? null;
    const code = context?.promoCode?.trim().toUpperCase() ?? '';
    if (context === null || code === '') return null;
    const rule = this.promotions.rules.find(
      (item) => item.promotion?.promoCode === code,
    );
    if (!rule)
      return {
        code,
        status: PromoCodeStatus.NOT_FOUND,
        ruleId: null,
        reason: null,
        minVisitTotal: null,
      };
    const result = (
      status: PromoCodeStatus,
      reason: PriceRuleSkipReason | null = null,
    ): PromoCodeResult => ({
      code,
      status,
      ruleId: rule.id,
      reason,
      minVisitTotal:
        reason === PriceRuleSkipReason.BELOW_MIN_TOTAL
          ? (rule.promotion?.minVisitTotal ?? null)
          : null,
    });
    if (quote.lines.some((line) => line.discount?.ruleId === rule.id))
      return result(PromoCodeStatus.APPLIED);
    if (
      quote.lines.some((line) =>
        line.eligible.some((candidate) => candidate.ruleId === rule.id),
      )
    )
      return result(PromoCodeStatus.BETTER_APPLIED);
    // No visit time yet: the schedule cannot hold.
    const reason =
      request.visit === null
        ? PriceRuleSkipReason.OUT_OF_INTERVAL
        : this.promotionReason(rule, request, quote, request.visit, context);
    return reason === null
      ? result(PromoCodeStatus.BETTER_APPLIED)
      : result(PromoCodeStatus.NOT_APPLICABLE, reason);
  }

  /**
   * Surcharges that reach a target, each from `price` (plan 2.5): all matching rules add
   * up; when an exclusive holiday rule matches, only exclusive holiday rules apply.
   */
  private surcharges(
    active: readonly CompiledRule[],
    context: RuleTargetContext,
    price: number,
  ): PriceAdjustment[] {
    return this.applicable(active, context).map((rule) =>
      this.surchargeLayer(
        rule,
        rule.valueType === PriceValueType.PERCENT
          ? RoundingCalculator.percent(price, rule.value)
          : rule.value,
      ),
    );
  }

  private surchargeLayer(rule: CompiledRule, amount: number): PriceAdjustment {
    return {
      kind: PriceAdjustmentKind.SURCHARGE,
      ruleId: rule.id,
      title: rule.name,
      publicTitle: null,
      valueType: rule.valueType,
      value: rule.value,
      amount,
    };
  }

  /** The PEOPLE layer: part of the list price, never a discount. */
  private peopleLayer(guests: GuestExtra, amount: number): PriceAdjustment {
    return {
      kind: PriceAdjustmentKind.PEOPLE,
      ruleId: null,
      title: GuestExtraCalculator.title(guests),
      publicTitle: null,
      valueType: null,
      value: null,
      amount,
    };
  }

  private applicable(
    active: readonly CompiledRule[],
    context: RuleTargetContext,
  ): CompiledRule[] {
    const matched = active.filter(
      (rule) => rule.targetReason(context) === null,
    );
    const exclusive = matched.filter((rule) => rule.holidayExclusive);
    return exclusive.length > 0 ? exclusive : matched;
  }

  /** Only a price a rule or the guests changed is rounded; never below 0. */
  private listPrice(staffPrice: number, raw: number): number {
    return raw === staffPrice
      ? staffPrice
      : RoundingCalculator.round(raw, this.roundingStep, RoundingMode.NEAREST);
  }

  private roundingAdjustments(amount: number): PriceAdjustment[] {
    if (amount === 0) return [];
    return [
      {
        kind: PriceAdjustmentKind.ROUNDING,
        ruleId: null,
        title: ROUNDING_TITLE,
        publicTitle: null,
        valueType: null,
        value: null,
        amount,
      },
    ];
  }

  private sumOf(adjustments: readonly PriceAdjustment[]): number {
    return adjustments.reduce((sum, adjustment) => sum + adjustment.amount, 0);
  }

  /** What rule targets are matched against: the package, or each line. */
  private targetContexts(request: QuoteRequest): RuleTargetContext[] {
    const fixed = this.isFixedBundle(request.bundleId);
    const lineContext = (line: QuoteLineRequest) =>
      serviceTargetContext(
        line.serviceId,
        this.requireService(line.serviceId).categoryId,
        this.lineBundleId(request, line),
      );
    if (!fixed) return request.lines.map(lineContext);
    return [
      serviceTargetContext(null, null, request.bundleId),
      ...request.lines.filter((line) => line.outsideBundle).map(lineContext),
    ];
  }

  /**
   * The priced units of a visit with their staff and time: a FIXED bundle is one package of its
   * lines, every other line (a separate service, a SUM bundle line, a service added to a bundle)
   * is its own unit; an hourly line carries its segments.
   */
  private pricedUnits(request: QuoteRequest): PricedUnit[] {
    const date = request.visit?.date ?? this.today;
    const lineUnit = (line: QuoteLineRequest): PricedUnit => {
      const service = this.requireService(line.serviceId);
      const bundleId = this.lineBundleId(request, line);
      const range = this.lineRange(line, bundleId, request.visit, date);
      return {
        context: serviceTargetContext(service.id, service.categoryId, bundleId),
        staffIds: [line.staffId],
        clientShare: line.clientShare !== false,
        range,
        serviceMinutes: range?.minutes ?? service.durationMinutes,
      };
    };
    if (!this.isFixedBundle(request.bundleId))
      return request.lines.map(lineUnit);
    const bundleLines = request.lines.filter((line) => !line.outsideBundle);
    return [
      {
        context: serviceTargetContext(null, null, request.bundleId),
        staffIds: bundleLines.map((line) => line.staffId),
        clientShare: bundleLines.every((line) => line.clientShare !== false),
        range: null,
        serviceMinutes: this.packageMinutes(bundleLines),
      },
      ...request.lines.filter((line) => line.outsideBundle).map(lineUnit),
    ];
  }

  /** Service time of a FIXED bundle package: the catalog lengths of its lines. */
  private packageMinutes(lines: readonly QuoteLineRequest[]): number {
    return lines.reduce(
      (sum, line) => sum + this.requireService(line.serviceId).durationMinutes,
      0,
    );
  }

  /** quantity x unit price, half up to a minor unit. */
  private static lineAmount(quantityMilli: number, unitPrice: number): number {
    if (!Number.isSafeInteger(quantityMilli) || quantityMilli < 0)
      throw new RangeError(`Invalid quantity ${quantityMilli}`);
    const product = quantityMilli * unitPrice;
    if (Number.isSafeInteger(product))
      return Math.floor((product + MILLI / 2) / MILLI);
    return Number(
      (BigInt(quantityMilli) * BigInt(unitPrice) + BigInt(MILLI / 2)) /
        BigInt(MILLI),
    );
  }

  private listLineTotal(line: ProductQuoteLineRequest, date: string): number {
    return PriceBook.lineAmount(
      line.quantityMilli,
      this.productPriceAt(line.productLocationId, date),
    );
  }

  private productContext(product: PricingProductEntry): RuleTargetContext {
    return productTargetContext(product.productId, product.categoryId);
  }

  private productLine(
    line: ProductQuoteLineRequest,
    index: number,
    request: ProductQuoteRequest,
    visitListTotal: number,
  ): ProductLineQuote {
    const product = this.requireProduct(line.productLocationId);
    const listUnitPrice = this.productPriceAt(
      line.productLocationId,
      request.time.date,
    );
    const listLineTotal = PriceBook.lineAmount(
      line.quantityMilli,
      listUnitPrice,
    );
    const base = {
      productLocationId: product.productLocationId,
      productId: product.productId,
      baseUnitPrice: listUnitPrice,
      listUnitPrice,
      listLineTotal,
      customUnitPrice: line.customUnitPrice,
    };
    const context = request.context;
    if (line.customUnitPrice !== null || context === null) {
      const lineSubtotal =
        line.customUnitPrice === null
          ? listLineTotal
          : PriceBook.lineAmount(line.quantityMilli, line.customUnitPrice);
      return {
        ...base,
        lineSubtotal,
        discountTotal: 0,
        lineTotal: lineSubtotal,
        adjustments: [],
        discount: null,
        eligible: [],
        ineligible: [],
      };
    }
    // AMOUNT: per piece for counted products, once per line for weighed or measured ones.
    const perPiece = product.unit === ProductUnit.PIECE;
    const options = this.lineDiscounts(
      this.productContext(product),
      [line.sellerStaffId],
      listLineTotal,
      visitListTotal,
      request.time,
      context,
      context.client.productsDiscountBp === null
        ? null
        : {
            bp: context.client.productsDiscountBp,
            source: context.client.productsDiscountSource,
          },
      (rule) =>
        rule.valueType === PriceValueType.PERCENT
          ? listLineTotal -
            RoundingCalculator.percent(listLineTotal, rule.value)
          : listLineTotal -
            (perPiece
              ? PriceBook.lineAmount(line.quantityMilli, rule.value)
              : rule.value),
      { noVisit: context.visitStartMs === null, serviceMinutes: null },
    );
    const chosen = this.choose(options.eligible, context.choice?.[index]);
    const discountTotal =
      chosen === null || chosen.amount <= 0 ? 0 : chosen.amount;
    const discount: PriceAdjustment | null =
      chosen === null || discountTotal === 0
        ? null
        : {
            kind: chosen.kind,
            ruleId: chosen.ruleId,
            title: chosen.title,
            publicTitle: chosen.publicTitle,
            valueType: chosen.valueType,
            value: chosen.value,
            amount: -discountTotal,
          };
    return {
      ...base,
      lineSubtotal: listLineTotal,
      discountTotal,
      lineTotal: listLineTotal - discountTotal,
      adjustments: discount === null ? [] : [discount],
      discount,
      eligible: options.eligible,
      ineligible: options.ineligible,
    };
  }

  /**
   * First reason a promotion does not reach the product lines: DISABLED, then targets
   * (EXCLUDED wins over NOT_TARGETED), then the schedule, then its conditions on the first
   * targeted line. Targets go before the schedule: a promotion for services or for other
   * products does not relate to the line at any time.
   */
  private productPromotionReason(
    rule: CompiledRule,
    request: ProductQuoteRequest,
    quote: ProductsQuote,
  ): PriceRuleSkipReason | null {
    const context = request.context;
    if (context === null) return null;
    if (!rule.enabled) return PriceRuleSkipReason.DISABLED;
    const contexts = request.lines.map((line) =>
      this.productContext(this.requireProduct(line.productLocationId)),
    );
    const targetReason = this.targetReason(rule, contexts);
    if (targetReason !== null) return targetReason;
    const { day } = this.promotions.onDate(request.time.date);
    const timeReason = rule.timeReason(day, request.time.minute);
    if (timeReason !== null) return timeReason;
    const index = contexts.findIndex(
      (target) => rule.targetReason(target) === null,
    );
    return (
      rule.promotion?.conditionReason({
        context,
        day,
        staffIds: [request.lines[index].sellerStaffId],
        visitListTotal: request.otherListTotal + quote.listTotal,
        noVisit: context.visitStartMs === null,
        serviceMinutes: null,
      }) ?? null
    );
  }

  /** The promo code on product lines, by the stage 4 algorithm. */
  private productPromoCodeResult(
    request: ProductQuoteRequest,
    quote: ProductsQuote,
  ): PromoCodeResult | null {
    const context = request.context;
    const code = context?.promoCode?.trim().toUpperCase() ?? '';
    if (context === null || code === '') return null;
    const rule = this.promotions.rules.find(
      (item) => item.promotion?.promoCode === code,
    );
    if (!rule)
      return {
        code,
        status: PromoCodeStatus.NOT_FOUND,
        ruleId: null,
        reason: null,
        minVisitTotal: null,
      };
    const result = (
      status: PromoCodeStatus,
      reason: PriceRuleSkipReason | null = null,
    ): PromoCodeResult => ({
      code,
      status,
      ruleId: rule.id,
      reason,
      minVisitTotal:
        reason === PriceRuleSkipReason.BELOW_MIN_TOTAL
          ? (rule.promotion?.minVisitTotal ?? null)
          : null,
    });
    if (quote.lines.some((line) => line.discount?.ruleId === rule.id))
      return result(PromoCodeStatus.APPLIED);
    if (
      quote.lines.some((line) =>
        line.eligible.some((candidate) => candidate.ruleId === rule.id),
      )
    )
      return result(PromoCodeStatus.BETTER_APPLIED);
    const reason = this.productPromotionReason(rule, request, quote);
    return reason === null
      ? result(PromoCodeStatus.BETTER_APPLIED)
      : result(PromoCodeStatus.NOT_APPLICABLE, reason);
  }

  private requireProduct(productLocationId: string): PricingProductEntry {
    const product = this.products.get(productLocationId);
    if (!product) throw new Error(`Product ${productLocationId} is not priced`);
    return product;
  }

  /** Null when the rule targets some line; otherwise EXCLUDED wins over NOT_TARGETED. */
  private targetReason(
    rule: CompiledRule,
    contexts: readonly RuleTargetContext[],
  ): PriceRuleSkipReason | null {
    let reason: PriceRuleSkipReason = PriceRuleSkipReason.NOT_TARGETED;
    for (const context of contexts) {
      const contextReason = rule.targetReason(context);
      if (contextReason === null) return null;
      if (contextReason === PriceRuleSkipReason.EXCLUDED)
        reason = contextReason;
    }
    return reason;
  }

  /**
   * Enabled rules that target some line of the request, at any time: surcharges, and
   * promotions when the request has a context.
   */
  private relevantRules(request: QuoteRequest): Set<CompiledRule> {
    const contexts = this.targetContexts(request);
    const reaches = (rule: CompiledRule) =>
      rule.enabled &&
      contexts.some((context) => rule.targetReason(context) === null);
    return new Set([
      ...this.rules.rules.filter(reaches),
      ...(request.context ? this.promotions.rules.filter(reaches) : []),
    ]);
  }

  /** 0 and every interval edge of these rules, ascending: where the price may change. */
  private segmentStarts(rules: readonly CompiledRule[]): number[] {
    const starts = new Set<number>([0]);
    for (const rule of rules)
      for (const edge of rule.breakpoints) starts.add(edge);
    return [...starts].sort((a, b) => a - b);
  }

  private coveringAt(
    rules: readonly CompiledRule[],
    minute: number,
  ): CompiledRule[] {
    return rules.filter((rule) => rule.coversMinute(minute));
  }

  /** Staff price of a separate service and the layer that explains it, if any. */
  private staffLayer(
    serviceId: string,
    staffId: string | null,
    date: string,
  ): StaffPriceLayer {
    const base = this.basePriceAt(serviceId, date);
    const staff = staffId === null ? undefined : this.staff.get(staffId);
    if (!staff) return { price: base, adjustment: null };
    const service = this.requireService(serviceId);
    // A null price on a date drops the personal or level price: the next layer applies.
    const personal = this.timeline.resolve(
      staffKey(serviceId, staff.id),
      date,
      staff.servicePrices[serviceId] ?? null,
    );
    if (personal !== null)
      return this.layer(PriceAdjustmentKind.STAFF, staff.name, personal, base);
    const level = staff.levelId ? this.levels.get(staff.levelId) : undefined;
    const levelPrice = level
      ? this.timeline.resolve(
          levelKey(serviceId, level.id),
          date,
          service.levelPrices[level.id] ?? null,
        )
      : null;
    if (level && levelPrice !== null)
      return this.layer(
        PriceAdjustmentKind.LEVEL,
        level.name,
        levelPrice,
        base,
      );
    return { price: base, adjustment: null };
  }

  private layer(
    kind: PriceAdjustmentKind,
    title: string,
    price: number,
    basePrice: number,
  ): StaffPriceLayer {
    if (price === basePrice) return { price, adjustment: null };
    const adjustment: PriceAdjustment = {
      kind,
      ruleId: null,
      title,
      publicTitle: null,
      valueType: null,
      value: null,
      amount: price - basePrice,
    };
    return { price, adjustment };
  }

  private isFixedBundle(bundleId: string | null): boolean {
    return (
      bundleId !== null &&
      this.bundles.get(bundleId)?.pricingMode === BundlePricingMode.FIXED
    );
  }

  private requireBundle(bundleId: string): PricingBundleEntry {
    const bundle = this.bundles.get(bundleId);
    if (!bundle) throw new Error(`Bundle ${bundleId} is not priced`);
    return bundle;
  }

  private requireService(serviceId: string): PricingServiceEntry {
    const service = this.services.get(serviceId);
    if (!service) throw new Error(`Service ${serviceId} is not priced`);
    return service;
  }
}

/** A segment of an hourly line for «Проверка цены». */
function pricedSegment(item: SegmentPrice): PricedSegment {
  const hour = BigInt(item.hourPrice + item.extraHourPrice);
  const rateUnits = item.surcharges.reduce(
    (sum, rule) =>
      sum +
      (rule.valueType === PriceValueType.PERCENT
        ? hour * BigInt(rule.value)
        : BigInt(rule.value) * RANGE_BP),
    hour * RANGE_BP,
  );
  return {
    date: item.segment.day.date,
    startMinute: item.segment.startMinute,
    minutes: item.segment.minutes,
    hourPrice: item.hourPrice,
    extraHourPrice: item.extraHourPrice,
    rate: Number(
      RangeUnitsCalculator.floorDiv(rateUnits + RANGE_BP / 2n, RANGE_BP),
    ),
    ruleIds: item.surcharges.map((rule) => rule.id),
  };
}
