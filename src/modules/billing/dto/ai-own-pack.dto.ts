import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';

/** A pack agreed for one business, sold by the month. */
export class AiOwnPackDto {
  @ApiProperty({ example: 1000, description: 'Dialogues a month' })
  @IsInt()
  @Min(1)
  @Max(100_000)
  dialogs: number;

  @IsPositivePrice('For a month, in the currency of the country')
  price: string;
}
