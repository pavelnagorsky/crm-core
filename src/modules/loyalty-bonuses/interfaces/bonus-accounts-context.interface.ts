import { BrandBonusLocale } from '../program/interfaces/brand-bonus-locale.interface.js';
import { BonusProgramWithLevels } from './bonus-program-with-levels.interface.js';

/** What the rows of the bonus accounts list are read and shown with. */
export interface BonusAccountsContext {
  program: BonusProgramWithLevels | null;
  locale: BrandBonusLocale;
  /** Today in the brand zone. */
  today: string;
}
