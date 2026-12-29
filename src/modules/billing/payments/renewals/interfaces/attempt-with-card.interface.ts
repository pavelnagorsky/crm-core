import { RenewalAttempt, RenewalConsent, SavedCard } from '@prisma/client';

export interface AttemptWithCard extends RenewalAttempt {
  card: SavedCard;
  consent: RenewalConsent;
}
