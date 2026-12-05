import { AbonementUnusableReason } from '../enums/abonement-unusable-reason.enum.js';

/** An ACCOUNT choice that does not fit its line: 409 ABONEMENT_NOT_APPLICABLE. */
export interface AbonementRejection {
  accountId: string;
  reason: AbonementUnusableReason;
}
