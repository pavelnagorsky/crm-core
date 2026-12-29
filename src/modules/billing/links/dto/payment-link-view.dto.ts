import { ApiProperty } from '@nestjs/swagger';
import { SubscriptionPaymentStatus } from '@prisma/client';
import { SELLER } from '../../documents/constants/seller.js';
import { PaymentReference } from '../../compute/payment-reference.js';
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

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'Start of what it buys today or, when paid, has bought. null: no term, or not known while the bank is checking',
  })
  startsAt: Date | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Exclusive; null together with `startsAt`',
  })
  endsAt: Date | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Europe/Minsk',
    description: 'The zone of the business, for the days; null for UNAVAILABLE',
  })
  timezone: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The link works until then; null for UNAVAILABLE',
  })
  expiresAt: Date | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'KL-000141',
    description: 'PAID: the number of the payment',
  })
  paymentNumber: string | null;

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
    period,
    timezone,
    isChecking,
  }: PaymentLinkView): PaymentLinkViewDto {
    const last = link?.payments[0];
    const paid =
      state === PayPageState.PAID
        ? link?.payments.find(
            ({ status }) => status === SubscriptionPaymentStatus.PAID,
          )
        : undefined;
    return Object.assign(new PaymentLinkViewDto(), {
      state,
      businessName,
      terms: link && PaymentLinkTermsDto.of(link),
      startsAt: period?.periodStart ?? null,
      endsAt: period?.periodEnd ?? null,
      timezone,
      expiresAt: link?.expiresAt ?? null,
      paymentNumber: paid ? PaymentReference.format(paid.number) : null,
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
