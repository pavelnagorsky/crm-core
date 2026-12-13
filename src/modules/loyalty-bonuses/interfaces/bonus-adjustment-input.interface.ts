import { BonusAdjustmentKind } from '../enums/bonus-adjustment-kind.enum.js';

/** A manual grant or deduction for several clients (docs/loyalty-stage2-api.md, section 8). */
export interface BonusAdjustmentInput {
  clientIds: string[];
  kind: BonusAdjustmentKind;
  amount: number;
  reason: string;
  /** A GRANT with an SMS to each client; always false for DEDUCT. */
  notify: boolean;
  locationId: string;
  idempotencyKey: string;
}
