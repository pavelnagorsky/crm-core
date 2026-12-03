import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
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
} from 'class-validator';
import { IsOptionalPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { CERTIFICATE_VALIDITY_MAX_DAYS } from '../constants/loyalty.constants.js';
import { CertificateAmountType } from '../enums/certificate-amount-type.enum.js';
import { CertificateValidityUnit } from '../enums/certificate-validity-unit.enum.js';
import { CertificateTemplateInput } from '../interfaces/certificate-template-input.interface.js';

const MAX_LOCATIONS = 500;

export class SaveCertificateTemplateDto implements CertificateTemplateInput {
  @ApiProperty({ type: String, minLength: 1, maxLength: 100 })
  @IsString()
  @MaxLength(100)
  name: string;

  @ApiProperty({ enum: CertificateAmountType, enumName: 'CertificateAmountType' })
  @IsEnum(CertificateAmountType)
  amountType: CertificateAmountType;

  @IsOptionalPositivePrice(
    'FIXED: required, 1.00-100000.00. Saved as null with RANGE.',
  )
  amount?: string | null;

  @IsOptionalPositivePrice(
    'RANGE: required, 1.00 <= minAmount < maxAmount <= 100000.00. Saved as null with FIXED.',
  )
  minAmount?: string | null;

  @IsOptionalPositivePrice('RANGE: required. Saved as null with FIXED.')
  maxAmount?: string | null;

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

  @ApiProperty({
    enum: CertificateValidityUnit,
    enumName: 'CertificateValidityUnit',
  })
  @IsEnum(CertificateValidityUnit)
  validityUnit: CertificateValidityUnit;

  @ApiProperty({
    type: Boolean,
    description:
      'At least one of forServices and forProducts is true, otherwise 400 CERTIFICATE_SCOPE_EMPTY.',
  })
  @IsBoolean()
  forServices: boolean;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  forProducts: boolean;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  allLocations: boolean;

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    required: false,
    nullable: true,
    description:
      'allLocations = false: 1+ active locations of the brand. Ignored with allLocations.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_LOCATIONS)
  @IsUUID('all', { each: true })
  locationIds?: string[] | null;

  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: 1000,
    description: '«Порядок погашения», printed on the blank.',
  })
  @IsString()
  @MaxLength(1000)
  terms: string;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  onSale: boolean;
}
