import { CalendarDayParser } from '../compile/calendar-day.parser.js';
import { CompiledRule } from '../compile/compiled-rule.js';
import { RuleTargetContext } from '../compile/interfaces/rule-target-context.interface.js';
import { RANGE_BP } from '../constants/range-units.constants.js';
import { PriceRuleSkipReason } from '../enums/price-rule-skip-reason.enum.js';
import { PriceValueType } from '../enums/price-value-type.enum.js';
import { HourlyPricerHost } from '../interfaces/hourly-pricer-host.interface.js';
import { LineSegment } from '../interfaces/line-segment.interface.js';
import { ListedLine } from '../interfaces/listed-line.interface.js';
import { PriceAdjustment } from '../interfaces/price-adjustment.interface.js';
import { PricingServiceEntry } from '../interfaces/pricing-service-entry.interface.js';
import { QuoteLineRequest } from '../interfaces/quote-line-request.interface.js';
import { RangeLinePrice } from '../interfaces/range-line-price.interface.js';
import { RuleCoverage } from '../interfaces/rule-coverage.interface.js';
import { SegmentPrice } from '../interfaces/segment-price.interface.js';
import { VisitTime } from '../interfaces/visit-time.interface.js';
import { GuestExtraCalculator } from './guest-extra.calculator.js';
import { LineSegmentsCalculator } from './line-segments.calculator.js';
import { RangeUnitsCalculator } from './range-units.calculator.js';
import { RoundingCalculator } from './rounding.calculator.js';

/**
 * Hourly (RANGE) lines of the price book (docs/resources-rental-tech.md, 5.2 and 6): the segments of a line, its
 * price by segments, what a rule covers and the discount of a promotion on the covered part. Pure, like the book: it
 * reads the catalog, the staff prices and the surcharges through the host.
 */
export class HourlyLinePricer {
  constructor(private readonly host: HourlyPricerHost) {}

  /**
   * Segments of an hourly line (docs/resources-rental-tech.md, 5.2): its span; else its minutes
   * (the default length) from the visit start; without a visit one segment no rule covers. Null
   * for a FIXED line and for the price of an hour.
   */
  segments(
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
        this.host.timezone,
        this.host.edges,
      );
    const minutes = line.minutes ?? service.durationMinutes;
    if (visit !== null)
      return LineSegmentsCalculator.fromLocal(visit, minutes, this.host.edges);
    return [{ day: CalendarDayParser.parse(date), startMinute: null, minutes }];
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
  price(
    line: QuoteLineRequest,
    target: RuleTargetContext,
    segments: readonly LineSegment[],
  ): ListedLine {
    const serviceId = line.serviceId;
    const guests = GuestExtraCalculator.of(
      this.host.service(serviceId),
      line.people,
    );
    const extraHourPrice = guests?.amount ?? 0;
    let layer: PriceAdjustment | null = null;
    let baseUnits = 0n;
    let staffUnits = 0n;
    let peopleUnits = 0n;
    const priced = segments.map((segment): SegmentPrice => {
      const date = segment.day.date;
      const staff = this.host.staffLayer(serviceId, line.staffId, date);
      layer ??= staff.adjustment;
      const baseHourPrice = this.host.basePriceAt(serviceId, date);
      const minutes = BigInt(segment.minutes);
      const hour = BigInt(staff.price + extraHourPrice);
      const surcharges = this.host.applicable(
        this.host.surcharges
          .onDate(date)
          .rules.filter((rule) => this.covers(rule, segment)),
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
    for (const rule of this.host.surcharges.rules) {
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
    const listPrice = this.host.listPrice(staffPrice, listBeforeStep);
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
          ? [this.host.peopleLayer(guests, peopleAmount)]
          : []),
        ...rules
          .map((rule, index) => this.host.surchargeLayer(rule, amounts[index]))
          .filter((adjustment) => adjustment.amount !== 0),
        ...this.host.roundingAdjustments(listPrice - listBeforeStep),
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
  private covers(rule: CompiledRule, segment: LineSegment): boolean {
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
      this.covers(rule, segment),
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
  timeReason(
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
  promotionPrice(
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
}
