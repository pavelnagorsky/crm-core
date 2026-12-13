import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';

export class BonusNextLevelDto {
  @ApiProperty({ type: String })
  name: string;

  @ApiPrice({ description: 'What is left to buy over 12 months to reach it, not below 0.' })
  remaining: string;
}
