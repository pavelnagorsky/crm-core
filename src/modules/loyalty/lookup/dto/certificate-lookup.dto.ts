import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { CertificateBriefDto } from '../../../loyalty-certificates/dto/certificate-brief.dto.js';
import { CertificateUnusableReason } from '../../enums/certificate-unusable-reason.enum.js';

/** A certificate found by its code for a payment (docs/loyalty-stage1-api.md, section 4). */
export class CertificateLookupDto {
  @ApiProperty({ type: () => CertificateBriefDto })
  certificate: CertificateBriefDto;

  @ApiProperty({ type: Boolean })
  usable: boolean;

  @ApiProperty({
    enum: CertificateUnusableReason,
    enumName: 'CertificateUnusableReason',
    nullable: true,
    description: 'WRONG_SCOPE: the order has no lines the certificate may pay.',
  })
  unusableReason: CertificateUnusableReason | null;

  @ApiPrice({
    description:
      'min(balance, the order base the certificate may pay, other certificates aside); 0 without orderId/bookingId or when not usable.',
  })
  maxAmount: string;

  @ApiProperty({
    type: Boolean,
    description: 'The certificate has no client and the order has one: the payment links it.',
  })
  linkOnPayment: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'Linked to another client than the order one; the payment is still allowed.',
  })
  linkedToOtherClient: boolean;
}
