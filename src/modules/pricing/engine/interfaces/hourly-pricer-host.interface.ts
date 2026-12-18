import { CompiledRule } from '../compile/compiled-rule.js';
import { CompiledRuleSet } from '../compile/compiled-rule-set.js';
import { RuleTargetContext } from '../compile/interfaces/rule-target-context.interface.js';
import { GuestExtra } from './guest-extra.interface.js';
import { PriceAdjustment } from './price-adjustment.interface.js';
import { PricingServiceEntry } from './pricing-service-entry.interface.js';
import { StaffPriceLayer } from './staff-price-layer.interface.js';

/** What the hourly line pricer reads from its price book. */
export interface HourlyPricerHost {
  readonly timezone: string;
  /** Every interval edge of every rule, ascending: where an hourly line is cut. */
  readonly edges: readonly number[];
  readonly surcharges: CompiledRuleSet;
  service(serviceId: string): PricingServiceEntry;
  staffLayer(serviceId: string, staffId: string | null, date: string): StaffPriceLayer;
  basePriceAt(serviceId: string, date: string): number;
  applicable(active: readonly CompiledRule[], context: RuleTargetContext): CompiledRule[];
  listPrice(staffPrice: number, raw: number): number;
  peopleLayer(guests: GuestExtra, amount: number): PriceAdjustment;
  surchargeLayer(rule: CompiledRule, amount: number): PriceAdjustment;
  roundingAdjustments(amount: number): PriceAdjustment[];
}
