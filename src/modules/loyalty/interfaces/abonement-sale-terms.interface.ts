import { Prisma } from '@prisma/client';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementSaleCounter } from './abonement-sale-counter.interface.js';

/**
 * A template resolved for a sale at a location: everything the abonement copies from it.
 * Editing the template later does not change a sold abonement (its composition is live, see
 * docs/loyalty-stage3-api.md, «Состав»).
 */
export interface AbonementSaleTerms {
  templateId: string;
  name: string;
  price: Prisma.Decimal;
  counterMode: AbonementCounterMode;
  validityValue: number;
  validityUnit: ValidityUnit;
  startMode: AbonementStartMode;
  /** ON_FIRST_VISIT only. */
  startWithinDays: number | null;
  freezeMaxTimes: number;
  freezeMaxDays: number;
  /** SHARED: one; PER_SERVICE: one per active line, in line order. */
  counters: AbonementSaleCounter[];
}
