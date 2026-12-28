import { ApiProperty } from '@nestjs/swagger';
import { BillingPeriod } from '@prisma/client';
import { SubscriptionState } from '../../billing/enums/subscription-state.enum.js';
import { BrandSubscriptionState } from '../../billing/interfaces/brand-subscription-state.interface.js';
import { PlatformOpenPaymentDto } from './platform-open-payment.dto.js';

export class PlatformBusinessSubscriptionDto {
  @ApiProperty({ enum: SubscriptionState, enumName: 'SubscriptionState' })
  state: SubscriptionState;

  @ApiProperty({ type: String, nullable: true })
  planName: string | null;

  @ApiProperty({
    enum: BillingPeriod,
    enumName: 'BillingPeriod',
    nullable: true,
  })
  billingPeriod: BillingPeriod | null;

  @ApiProperty({ type: String, format: 'date-time' })
  accessEndsAt: Date;

  @ApiProperty({
    type: String,
    format: 'date',
    description: 'The last day with access, included',
  })
  lastAccessDate: string;

  @ApiProperty({ type: Number, nullable: true })
  daysLeft: number | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'The first moment without access after the grace days',
  })
  graceEndsAt: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  suspendedAt: Date | null;

  @ApiProperty({ type: String, nullable: true })
  suspendReason: string | null;

  @ApiProperty({ description: 'Paid with money, during the trial too' })
  isPaying: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The open request for «Сеть»',
  })
  customPlanRequestedAt: Date | null;

  @ApiProperty({
    type: () => PlatformOpenPaymentDto,
    isArray: true,
    description: 'Open payment requests, the oldest first',
  })
  pendingPayments: PlatformOpenPaymentDto[];

  static fromState(
    state: BrandSubscriptionState,
  ): PlatformBusinessSubscriptionDto {
    return Object.assign(new PlatformBusinessSubscriptionDto(), {
      state: state.state,
      planName: state.plan?.name ?? null,
      billingPeriod: state.billingPeriod,
      accessEndsAt: state.accessEndsAt,
      lastAccessDate: state.lastAccessDate,
      daysLeft: state.daysLeft,
      graceEndsAt: state.graceEndsAt,
      suspendedAt: state.suspendedAt,
      suspendReason: state.suspendReason,
      isPaying: state.isPaying,
      customPlanRequestedAt: state.customPlanRequestedAt,
      pendingPayments: state.pendingPayments.map((payment) =>
        PlatformOpenPaymentDto.fromPayment(payment),
      ),
    });
  }
}
