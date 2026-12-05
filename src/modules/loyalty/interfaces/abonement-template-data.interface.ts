import { Prisma } from '@prisma/client';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementTemplateLineData } from './abonement-template-line-data.interface.js';

/** A checked template, ready to save: fields of the other mode are null. */
export interface AbonementTemplateData {
  name: string;
  price: Prisma.Decimal;
  counterMode: AbonementCounterMode;
  /** SHARED only. */
  visits: number | null;
  /** SHARED: exactly one. */
  lines: AbonementTemplateLineData[];
  /** Distinct. */
  priceLevelIds: string[];
  validityValue: number;
  validityUnit: ValidityUnit;
  startMode: AbonementStartMode;
  /** ON_FIRST_VISIT only. */
  startWithinDays: number | null;
  freezeMaxTimes: number;
  freezeMaxDays: number;
  onSale: boolean;
}
