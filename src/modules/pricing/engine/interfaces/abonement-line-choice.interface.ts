import { AbonementChoiceMode } from '../enums/abonement-choice-mode.enum.js';

/** The abonement picked for a line; missing is AUTO. */
export interface AbonementLineChoice {
  mode: AbonementChoiceMode;
  /** ACCOUNT only. */
  accountId: string | null;
  /**
   * A stored choice applied again (a client moving the booking): an ACCOUNT that no longer fits
   * gives AUTO instead of a rejection.
   */
  fallbackToAuto?: boolean;
}
