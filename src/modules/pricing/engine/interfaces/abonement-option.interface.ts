import { AbonementUnusableReason } from '../enums/abonement-unusable-reason.enum.js';

/** An abonement of the client that has the service of the line, for the choice menu. */
export interface AbonementOption {
  accountId: string;
  name: string;
  /** Free visits of the counter before this line. */
  remaining: number;
  total: number;
  validUntil: string | null;
  usable: boolean;
  /** Null when usable; never NOT_COVERED. */
  reason: AbonementUnusableReason | null;
  /** LEVEL: names of the abonement levels in this location. */
  levelNames: string[];
  /** FROZEN: the last day of the freeze. */
  frozenUntil: string | null;
}
