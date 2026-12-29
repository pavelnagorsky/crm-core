import { SavedCard, SubscriptionPayment } from '@prisma/client';
import { AiAddonTerms } from '../../billing/interfaces/ai-addon-terms.interface.js';
import { AiPackOffer } from '../../billing/interfaces/ai-pack-offer.interface.js';
import { AutoRenewalView } from '../../billing/renewals/interfaces/auto-renewal-view.interface.js';
import { ClientAiUsage } from './client-ai-usage.interface.js';

/** Everything the cabinet shows about the AI for clients. */
export interface ClientAiState {
  /** False: the service of the AI is not connected to this environment. */
  isAvailable: boolean;
  terms: AiAddonTerms;
  usage: ClientAiUsage;
  /** «Попробовать ИИ»: neither the business nor this person has tried it. */
  canTry: boolean;
  offers: AiPackOffer[];
  pendingPayment: SubscriptionPayment | null;
  autoRenewal: AutoRenewalView | null;
  /** Of the business: the plan is charged with it too. */
  card: SavedCard | null;
}
