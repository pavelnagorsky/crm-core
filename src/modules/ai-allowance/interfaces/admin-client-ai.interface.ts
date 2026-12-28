import { Prisma, SubscriptionPayment } from '@prisma/client';
import { AiAddonMonth } from '../../billing/interfaces/ai-addon-month.interface.js';
import { AiAddonTerms } from '../../billing/interfaces/ai-addon-terms.interface.js';
import { ClientAiUsage } from './client-ai-usage.interface.js';

/** The AI for clients of a business, for the administrators of Klendo. */
export interface AdminClientAi {
  terms: AiAddonTerms;
  usage: ClientAiUsage;
  /** From the last one. */
  months: (AiAddonMonth & { used: number })[];
  /** US dollars from the first day of this month. */
  cost: Prisma.Decimal;
  payments: SubscriptionPayment[];
  brandName: string | null;
}
