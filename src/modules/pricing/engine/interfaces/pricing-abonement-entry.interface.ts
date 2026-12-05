import { PricingAbonementCounter } from './pricing-abonement-counter.interface.js';
import { PricingAbonementFreeze } from './pricing-abonement-freeze.interface.js';

/**
 * An ACTIVE abonement of the client as the engine prices it (docs/loyalty-stage3-api.md,
 * section 5). Loaded once per pricing; the engine never reads the database.
 */
export interface PricingAbonementEntry {
  accountId: string;
  name: string;
  /** Sale moment, UTC ms: the earlier sale wins a tie of AUTO. */
  issuedAtMs: number;
  /** Last valid day, YYYY-MM-DD; null while the term has not started. */
  validUntil: string | null;
  /**
   * The last day a visit may be on: validUntil, or for a term that has not started the start
   * deadline plus the term minus one day.
   */
  lastDay: string;
  freezes: readonly PricingAbonementFreeze[];
  /** Price levels the abonement works with, every location of the composition. */
  levelIds: readonly string[];
  counters: readonly PricingAbonementCounter[];
}
