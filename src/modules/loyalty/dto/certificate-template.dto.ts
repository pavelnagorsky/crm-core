import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { CertificateAmountType } from '../enums/certificate-amount-type.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { CertificateTemplateView } from '../interfaces/certificate-template-view.interface.js';
import { CertificateTemplateLocationDto } from './certificate-template-location.dto.js';

export class CertificateTemplateDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({
    enum: CertificateAmountType,
    enumName: 'CertificateAmountType',
  })
  amountType: CertificateAmountType;

  @ApiPrice({ nullable: true, description: 'FIXED only.' })
  amount: string | null;

  @ApiPrice({ nullable: true, description: 'RANGE only.' })
  minAmount: string | null;

  @ApiPrice({
    nullable: true,
    description: 'RANGE only; null: a sale goes up to 100000.00.',
  })
  maxAmount: string | null;

  @ApiProperty({ type: Number })
  validityValue: number;

  @ApiProperty({
    enum: ValidityUnit,
    enumName: 'ValidityUnit',
  })
  validityUnit: ValidityUnit;

  @ApiProperty({ type: Boolean })
  forServices: boolean;

  @ApiProperty({ type: Boolean })
  forProducts: boolean;

  @ApiProperty({ type: Boolean })
  allLocations: boolean;

  @ApiProperty({
    type: () => CertificateTemplateLocationDto,
    isArray: true,
    description: 'Active locations of the template; empty with allLocations.',
  })
  locations: CertificateTemplateLocationDto[];

  @ApiProperty({ type: String })
  terms: string;

  @ApiProperty({ type: Boolean })
  onSale: boolean;

  @ApiProperty({
    type: String,
    description: 'Currency of the brand locations.',
  })
  currency: string;

  @ApiProperty({
    type: Number,
    description:
      'Sold certificates of all time, without the ones voided with their sale.',
  })
  soldCount: number;

  @ApiProperty({ type: Date })
  createdAt: Date;

  @ApiProperty({ type: Date })
  updatedAt: Date;

  static fromView(view: CertificateTemplateView): CertificateTemplateDto {
    const { template } = view;
    const dto = new CertificateTemplateDto();
    dto.id = template.id;
    dto.name = template.name;
    dto.amountType = template.amountType;
    dto.amount = template.amount ? MoneyUtils.format(template.amount) : null;
    dto.minAmount = template.minAmount
      ? MoneyUtils.format(template.minAmount)
      : null;
    dto.maxAmount = template.maxAmount
      ? MoneyUtils.format(template.maxAmount)
      : null;
    dto.validityValue = template.validityValue;
    dto.validityUnit = template.validityUnit;
    dto.forServices = template.forServices;
    dto.forProducts = template.forProducts;
    dto.allLocations = template.allLocations;
    dto.locations = view.locations.map((location) => ({
      id: location.id,
      name: location.name,
    }));
    dto.terms = template.terms;
    dto.onSale = template.onSale;
    dto.currency = view.currency;
    dto.soldCount = view.soldCount;
    dto.createdAt = template.createdAt;
    dto.updatedAt = template.updatedAt;
    return dto;
  }
}
