import { Client } from '@prisma/client';
import { BonusLevelDiscount } from '../../loyalty/interfaces/bonus-level-discount.interface.js';
import { PricingAbonementEntry } from '../engine/interfaces/pricing-abonement-entry.interface.js';
import { PromotionUsage } from '../engine/interfaces/promotion-usage.interface.js';

/** What a pricing session reads once about its subject (PricingContextService.facts). */
export interface SubjectFacts {
  timezone: string;
  /** The moment of pricing. */
  now: Date;
  /** The edited booking (VisitQuoteSubject.bookingId); null without one. */
  edited: { id: string; createdAt: Date } | null;
  /** undefined: unknown client; null: a phone the brand does not know yet (a new client). */
  client: Client | null | undefined;
  /** The known client has no earlier live bookings (nor other sales, for a sale). */
  isNew: boolean;
  /** Uses of the limited promotions, by rule id. */
  usage: Record<string, PromotionUsage>;
  /** ACTIVE abonements of the client when the subject asks for them. */
  abonements: PricingAbonementEntry[];
  /** The discount of the known client's loyalty level; null - none (docs/loyalty-stage2-api.md, section 5). */
  levelDiscount: BonusLevelDiscount | null;
}
