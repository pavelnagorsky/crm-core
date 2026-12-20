import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IsOptionalPrice } from '../../../../shared/decorators/is-price.decorator.js';
import { IsOptionalPercent } from '../../../../shared/decorators/is-percent.decorator.js';
import { CommissionBase } from '../enums/commission-base.enum.js';
import { CompensationSalaryMode } from '../enums/compensation-salary-mode.enum.js';
import { ServiceCommissionRateDto } from './service-commission-rate.dto.js';

export class ReplaceCompensationPlanDto {
  @ApiProperty({ type: String, example: '2026-10-01' })
  @IsDateString()
  effectiveFrom: string;

  @IsOptionalPrice()
  fixedSalaryAmount?: string;

  @IsOptionalPrice()
  hourlyRate?: string;

  @IsOptionalPercent()
  serviceCommissionPercent?: string;

  @IsOptionalPercent()
  productCommissionPercent?: string;

  /** «% с сертификатов и абонементов»: empty - the seller earns nothing on them. */
  @IsOptionalPercent()
  loyaltySaleCommissionPercent?: string;

  @IsOptionalPrice(
    'For a group session at least one participant came to. Empty - nothing. 409 LOCATION_FEATURE_DISABLED when the branch runs no group sessions.',
  )
  groupSessionRate?: string;

  @IsOptionalPrice(
    'For every person who came to a group session, on top of groupSessionRate. Empty - nothing. 409 LOCATION_FEATURE_DISABLED when the branch runs no group sessions.',
  )
  groupAttendeeRate?: string;

  @ApiProperty({
    enum: CompensationSalaryMode,
    enumName: 'CompensationSalaryMode',
    required: false,
  })
  @IsOptional()
  @IsEnum(CompensationSalaryMode)
  salaryMode?: CompensationSalaryMode;

  @ApiProperty({
    enum: CommissionBase,
    enumName: 'CommissionBase',
    required: false,
    default: CommissionBase.CHARGED,
    description:
      'Price the commission percent is taken from: CHARGED - the price after discounts, LIST - the list price. Applies to service and product commission.',
  })
  @IsOptional()
  @IsEnum(CommissionBase)
  commissionBase?: CommissionBase;

  @ApiProperty({
    required: false,
    default: false,
    description:
      '«Не платить процент с части, оплаченной бонусами» (docs/loyalty-stage2-api.md, section 13): the share of a line in the bonus part of its payment comes off the commission base (any base), never below 0. Not set - false. Lines keep the plan of their first row.',
  })
  @IsOptional()
  @IsBoolean()
  excludeBonusPaidPart?: boolean;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    maxLength: 1000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @ApiProperty({
    type: () => ServiceCommissionRateDto,
    isArray: true,
    required: false,
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ServiceCommissionRateDto)
  serviceRates?: ServiceCommissionRateDto[];
}
