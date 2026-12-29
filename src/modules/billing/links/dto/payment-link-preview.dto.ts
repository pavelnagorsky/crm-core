import { ApiProperty } from '@nestjs/swagger';
import { PaymentLinkPreview } from '../interfaces/payment-link-preview.interface.js';
import { PaymentLinkDto } from './payment-link.dto.js';
import { PaymentLinkTermsDto } from './payment-link-terms.dto.js';

export class PaymentLinkPreviewDto extends PaymentLinkTermsDto {
  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt: Date;

  @ApiProperty({
    description:
      'false: a link for this cannot be made, the money is not taken online',
  })
  canPayOnline: boolean;

  @ApiProperty({
    type: () => PaymentLinkDto,
    nullable: true,
    description:
      'The link that works now for the same purpose: a new one switches it off. Always null for OTHER',
  })
  active: PaymentLinkDto | null;

  static fromEntity({
    terms,
    expiresAt,
    canPayOnline,
    active,
  }: PaymentLinkPreview): PaymentLinkPreviewDto {
    return Object.assign(
      PaymentLinkTermsDto.fill(new PaymentLinkPreviewDto(), terms),
      {
        expiresAt,
        canPayOnline,
        active: active && PaymentLinkDto.fromEntity(active),
      },
    );
  }
}
