import { BonusProgramWithLevels } from './bonus-program-with-levels.interface.js';
import { BrandBonusLocale } from '../program/interfaces/brand-bonus-locale.interface.js';

/** One brand of a daily run: its program, locale and the days whose work has come. */
export interface BonusDailyBrand {
  brandId: string;
  program: BonusProgramWithLevels;
  locale: BrandBonusLocale;
  /** Expiry and review are due up to this day (03:00). */
  expiryDay: string;
  /** Notices are due up to this day (12:00). */
  noticeDay: string;
  now: Date;
}
