import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MailingPromotionChoiceDto } from './mailing-promotion-choice.dto.js';

/** Lists of locations and promotions stay within this size. */
const LIST_MAX = 200;

export class UpdateMailingScenarioDto {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({ type: String, nullable: true, maxLength: 300, description: 'Null or the default text - the default one; checked as SMS texts of the MAILING family' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  text: string | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Required for LAPSED (14..365) and BIRTHDAY (0..14), null for REPEAT' })
  @IsOptional()
  @IsInt()
  days: number | null;

  @ApiProperty({ type: [String], description: 'Locations of the brand; empty - all' })
  @IsArray()
  @ArrayMaxSize(LIST_MAX)
  @IsUUID('all', { each: true })
  locationIds: string[];

  @ApiProperty({ type: [MailingPromotionChoiceDto], description: 'At most one per location: a live promotion of that location' })
  @IsArray()
  @ArrayMaxSize(LIST_MAX)
  @ValidateNested({ each: true })
  @Type(() => MailingPromotionChoiceDto)
  promotions: MailingPromotionChoiceDto[];
}
