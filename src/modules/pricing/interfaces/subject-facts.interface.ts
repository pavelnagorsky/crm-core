import { Client } from '@prisma/client';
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
}
