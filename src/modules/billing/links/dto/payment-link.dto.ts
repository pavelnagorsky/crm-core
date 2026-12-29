import { ApiProperty } from '@nestjs/swagger';
import { PaymentLinkState } from '../../enums/payment-link-state.enum.js';
import { AdminPaymentLink } from '../interfaces/admin-payment-link.interface.js';
import { PaymentLinkTermsDto } from './payment-link-terms.dto.js';

export class PaymentLinkDto extends PaymentLinkTermsDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  brandId: string;

  @ApiProperty({ type: String, nullable: true })
  brandName: string | null;

  @ApiProperty({ enum: PaymentLinkState, enumName: 'PaymentLinkState' })
  state: PaymentLinkState;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'What to send; null: the link does not work any more',
  })
  url: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  static fromEntity({
    link,
    state,
    url,
    brandName,
  }: AdminPaymentLink): PaymentLinkDto {
    return Object.assign(PaymentLinkTermsDto.fill(new PaymentLinkDto(), link), {
      id: link.id,
      brandId: link.brandId,
      brandName,
      state,
      url,
      expiresAt: link.expiresAt,
      createdAt: link.createdAt,
    });
  }
}
