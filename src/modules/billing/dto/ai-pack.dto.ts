import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { AiPackWithPrices } from '../interfaces/ai-pack-with-prices.interface.js';
import { AiPackPriceDto } from './ai-pack-price.dto.js';

/** A pack of dialogues of the AI for clients (admin). */
export class AiPackDto {
  @ApiProperty({ example: 150, description: 'Dialogues a month' })
  @IsInt()
  @Min(1)
  @Max(100_000)
  dialogs: number;

  @ApiProperty({ description: 'On sale' })
  @IsBoolean()
  active: boolean;

  @ApiProperty({
    type: () => AiPackPriceDto,
    isArray: true,
    description: 'A country without prices writes to us',
  })
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique(
    ({ countryCode, billingPeriod }: AiPackPriceDto) =>
      `${countryCode}:${billingPeriod}`,
  )
  @ValidateNested({ each: true })
  @Type(() => AiPackPriceDto)
  prices: AiPackPriceDto[];

  static fromEntity({ dialogs, active, prices }: AiPackWithPrices): AiPackDto {
    return Object.assign(new AiPackDto(), {
      dialogs,
      active,
      prices: prices.map(AiPackPriceDto.fromEntity),
    });
  }
}
