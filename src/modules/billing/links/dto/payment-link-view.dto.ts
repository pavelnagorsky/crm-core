import { ApiProperty } from '@nestjs/swagger';
import { SubscriptionPaymentStatus } from '@prisma/client';
import { SELLER } from '../../documents/constants/seller.js';
import { PayPageState } from '../enums/pay-page-state.enum.js';
import { PaymentLinkView } from '../interfaces/payment-link-view.interface.js';
import { PaymentLinkTermsDto } from './payment-link-terms.dto.js';
import { SellerDto } from './seller.dto.js';

export class PaymentLinkViewDto {
  @ApiProperty({ enum: PayPageState, enumName: 'PayPageState' })
  state: PayPageState;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'null for UNAVAILABLE',
  })
  businessName: string | null;

  @ApiProperty({
    type: () => PaymentLinkTermsDto,
    nullable: true,
    description: 'null for UNAVAILABLE',
  })
  terms: PaymentLinkTermsDto | null;

  @ApiProperty({ type: () => SellerDto })
  seller: SellerDto;

  @ApiProperty({
    description: 'The bank is taking the money now: ask again a bit later',
  })
  isChecking: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'READY: why the last try did not work, as `failureReason` of a payment',
  })
  failureReason: string | null;

  static fromEntity({
    state,
    link,
    businessName,
    isChecking,
  }: PaymentLinkView): PaymentLinkViewDto {
    const last = link?.payments[0];
    return Object.assign(new PaymentLinkViewDto(), {
      state,
      businessName,
      terms: link && PaymentLinkTermsDto.of(link),
      seller: { ...SELLER },
      isChecking,
      failureReason:
        state === PayPageState.READY &&
        last?.status === SubscriptionPaymentStatus.FAILED
          ? last.failureReason
          : null,
    });
  }
}
