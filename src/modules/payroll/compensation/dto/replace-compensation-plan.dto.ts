import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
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
