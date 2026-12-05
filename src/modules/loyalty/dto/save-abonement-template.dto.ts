import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import {
  ABONEMENT_FREEZE_MAX_DAYS,
  ABONEMENT_FREEZE_MAX_TIMES,
  ABONEMENT_MAX_LEVELS,
  ABONEMENT_MAX_LINES,
  ABONEMENT_MAX_VISITS,
  ABONEMENT_START_WITHIN_MAX_DAYS,
  CERTIFICATE_VALIDITY_MAX_DAYS,
} from '../constants/loyalty.constants.js';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementTemplateInput } from '../interfaces/abonement-template-input.interface.js';
import { SaveAbonementTemplateLineDto } from './save-abonement-template-line.dto.js';

export class SaveAbonementTemplateDto implements AbonementTemplateInput {
  @ApiProperty({ type: String, minLength: 1, maxLength: 100 })
  @IsString()
  @MaxLength(100)
  name: string;

  @IsPositivePrice('1.00-100000.00.')
  price: string;

  @ApiProperty({
    enum: AbonementCounterMode,
    enumName: 'AbonementCounterMode',
    description:
      'Fixed after the first sale: 409 ABONEMENT_TEMPLATE_MODE_LOCKED.',
  })
  @IsEnum(AbonementCounterMode)
  counterMode: AbonementCounterMode;

  @ApiProperty({
    type: Number,
    required: false,
    nullable: true,
    minimum: 1,
    maximum: ABONEMENT_MAX_VISITS,
    description:
      'SHARED: required, 1-200. PER_SERVICE: ignored (the sum of the lines).',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(ABONEMENT_MAX_VISITS)
  visits?: number | null;

  @ApiProperty({
    type: () => SaveAbonementTemplateLineDto,
    isArray: true,
    description: 'SHARED: exactly 1. PER_SERVICE: 1-20.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ABONEMENT_MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => SaveAbonementTemplateLineDto)
  lines: SaveAbonementTemplateLineDto[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    description:
      'Master levels of the composition locations, at least one per location: 400 ABONEMENT_LEVEL_MISSING, ABONEMENT_LEVEL_OUTSIDE_COMPOSITION.',
  })
  @IsArray()
  @ArrayMaxSize(ABONEMENT_MAX_LEVELS)
  @IsUUID('all', { each: true })
  priceLevelIds: string[];

  @ApiProperty({
    type: Number,
    minimum: 1,
    maximum: CERTIFICATE_VALIDITY_MAX_DAYS,
    description: 'DAY: 1-1095, MONTH: 1-36.',
  })
  @IsInt()
  @Min(1)
  @Max(CERTIFICATE_VALIDITY_MAX_DAYS)
  validityValue: number;

  @ApiProperty({ enum: ValidityUnit, enumName: 'ValidityUnit' })
  @IsEnum(ValidityUnit)
  validityUnit: ValidityUnit;

  @ApiProperty({ enum: AbonementStartMode, enumName: 'AbonementStartMode' })
  @IsEnum(AbonementStartMode)
  startMode: AbonementStartMode;

  @ApiProperty({
    type: Number,
    required: false,
    nullable: true,
    minimum: 1,
    maximum: ABONEMENT_START_WITHIN_MAX_DAYS,
    description: 'ON_FIRST_VISIT: required, 1-365. ON_SALE: ignored.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(ABONEMENT_START_WITHIN_MAX_DAYS)
  startWithinDays?: number | null;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: ABONEMENT_FREEZE_MAX_TIMES,
  })
  @IsInt()
  @Min(0)
  @Max(ABONEMENT_FREEZE_MAX_TIMES)
  freezeMaxTimes: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: ABONEMENT_FREEZE_MAX_DAYS,
    description: '0 with freezeMaxTimes = 0, otherwise 1-365.',
  })
  @IsInt()
  @Min(0)
  @Max(ABONEMENT_FREEZE_MAX_DAYS)
  freezeMaxDays: number;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  onSale: boolean;
}
