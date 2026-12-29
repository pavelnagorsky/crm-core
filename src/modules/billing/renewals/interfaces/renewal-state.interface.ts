import { SavedCard } from '@prisma/client';
import { RenewalOffer } from './renewal-offer.interface.js';
import { RenewalStep } from './renewal-step.interface.js';

export interface RenewalState {
  offer: RenewalOffer | null;
  card: SavedCard | null;
  /** Of the present period by any consent. */
  attempts: number;
  step: RenewalStep;
}
