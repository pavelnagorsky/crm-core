import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { IsOptionalPositivePrice } from '../../../shared/decorators/is-price.decorator.js';

/** A gift certificate sold in a sale (docs/loyalty-stage1-api.md, section 3). */
export class OrderCertificateItemDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description:
      'Template on sale at the location (GET locations/:locationId/certificate-templates). Off sale or not valid here: 409 CERTIFICATE_TEMPLATE_NOT_ON_SALE { templateId }; unknown: 404.',
  })
  @IsUUID()
  templateId: string;

  @IsOptionalPositivePrice(
    'RANGE templates: required, within [minAmount, maxAmount], or [minAmount, 100000.00] without maxAmount (400 VALIDATION_ERROR { field: amount }). FIXED: ignored, the template amount is the nominal.',
  )
  amount?: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'Seller, as with a product (400 ORDER_SELLER_INVALID). No commission is paid for a certificate.',
  })
  @IsOptional()
  @IsUUID()
  sellerStaffId?: string | null;
}
