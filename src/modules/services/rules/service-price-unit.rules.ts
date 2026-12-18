import { DurationMode } from '@prisma/client';
import { PriceUnit } from '../enums/price-unit.enum.js';

export function servicePriceUnit(mode: DurationMode): PriceUnit {
  return mode === DurationMode.RANGE ? PriceUnit.HOUR : PriceUnit.VISIT;
}
