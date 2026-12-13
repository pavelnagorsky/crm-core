import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { BonusNextLevelDto } from './bonus-next-level.dto.js';

export class ClientBonusNextLevelDto extends BonusNextLevelDto {
  @ApiPrice()
  threshold: string;
}
