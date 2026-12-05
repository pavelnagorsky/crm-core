import { AbonementChoiceMode } from '../enums/abonement-choice-mode.enum.js';
import { AbonementOption } from './abonement-option.interface.js';
import { AbonementRejection } from './abonement-rejection.interface.js';
import { LineAbonement } from './line-abonement.interface.js';

/** What AbonementMatcher decided for one line. */
export interface LineAbonementMatch {
  abonement: LineAbonement | null;
  options: AbonementOption[];
  choice: AbonementChoiceMode;
  rejected: AbonementRejection | null;
}
