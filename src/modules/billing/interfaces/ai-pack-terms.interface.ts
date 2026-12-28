import { AiAddon, Subscription } from '@prisma/client';

/** The part of the terms of a business that the prices of the packs depend on. */
export interface AiPackTerms {
  subscription: Pick<Subscription, 'countryCode'>;
  addon: Pick<AiAddon, 'customDialogs' | 'customPrice'> | null;
}
