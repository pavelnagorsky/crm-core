import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/** An abonement sold in a sale (docs/loyalty-stage3-api.md, section 3). */
export class OrderAbonementItemDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description:
      'Abonement template on sale at the location. Off sale or not valid here: 409 ABONEMENT_TEMPLATE_NOT_ON_SALE { templateId }; unknown: 404.',
  })
  @IsUUID()
  templateId: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'Seller, as with a product (400 ORDER_SELLER_INVALID). Earns the loyalty sale commission of the compensation plan.',
  })
  @IsOptional()
  @IsUUID()
  sellerStaffId?: string | null;
}
