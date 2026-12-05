import { AbonementUnusableReason } from '../engine/enums/abonement-unusable-reason.enum.js';

/** Payload of 409 ABONEMENT_NOT_APPLICABLE. */
export interface AbonementNotApplicable {
  /** Index of the service line in the request. */
  lineIndex: number;
  accountId: string;
  reason: AbonementUnusableReason;
}
