import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementTemplateLineInput } from './abonement-template-line-input.interface.js';

/** A template as the cabinet sends it (SaveAbonementTemplateDto). */
export interface AbonementTemplateInput {
  name: string;
  price: string;
  counterMode: AbonementCounterMode;
  visits?: number | null;
  lines: AbonementTemplateLineInput[];
  priceLevelIds: string[];
  validityValue: number;
  validityUnit: ValidityUnit;
  startMode: AbonementStartMode;
  startWithinDays?: number | null;
  freezeMaxTimes: number;
  freezeMaxDays: number;
  onSale: boolean;
}
