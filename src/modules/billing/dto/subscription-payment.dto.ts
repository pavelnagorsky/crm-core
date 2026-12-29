import { ApiProperty } from '@nestjs/swagger';
import {
  AiAddonPaymentKind,
  BillingActorRole,
  BillingPeriod,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
  PaymentSource,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentReference } from '../compute/payment-reference.js';

/** A payment as the brand owner sees it: no admin note. */
export class SubscriptionPaymentDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 123 })
  number: number;

  @ApiProperty({
    example: 'KL-000123',
    description: 'Number for the payment purpose',
  })
  displayNumber: string;

  @ApiProperty({
    enum: SubscriptionPaymentPurpose,
    enumName: 'SubscriptionPaymentPurpose',
    description:
      'What it pays for: the plan, the AI for clients or a service of ours',
  })
  purpose: SubscriptionPaymentPurpose;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Team',
    description:
      'Plan name at the moment of the request; null when it is not for the plan',
  })
  planName: string | null;

  @ApiProperty({
    enum: BillingPeriod,
    enumName: 'BillingPeriod',
    nullable: true,
    description: 'null for a bigger pack of the AI',
  })
  billingPeriod: BillingPeriod | null;

  @ApiProperty({
    enum: AiAddonPaymentKind,
    enumName: 'AiAddonPaymentKind',
    nullable: true,
    description: 'AI: new months or a bigger pack for the paid ones',
  })
  addonKind: AiAddonPaymentKind | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'AI: dialogues a month',
  })
  addonDialogs: number | null;

  @ApiProperty({ example: 'BY' })
  countryCode: string;

  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiPrice()
  amount: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'OTHER: what it is for',
  })
  title: string | null;

  @ApiProperty({
    enum: PaymentSource,
    enumName: 'PaymentSource',
  })
  source: PaymentSource;

  @ApiProperty({
    enum: SubscriptionPaymentStatus,
    enumName: 'SubscriptionPaymentStatus',
  })
  status: SubscriptionPaymentStatus;

  @ApiProperty({
    enum: SubscriptionPaymentMethod,
    enumName: 'SubscriptionPaymentMethod',
    nullable: true,
  })
  method: SubscriptionPaymentMethod | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Bank or ERIP reference',
  })
  reference: string | null;

  @ApiProperty({ type: String, nullable: true })
  failureReason: string | null;

  @ApiProperty({ type: String, nullable: true })
  ownerComment: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'PENDING: the request expires at this moment',
  })
  expiresAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  paidAt: Date | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Paid period start; set when the payment is applied',
  })
  periodStart: Date | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Paid period end, exclusive',
  })
  periodEnd: Date | null;

  @ApiProperty({ enum: BillingActorRole, enumName: 'BillingActorRole' })
  createdByRole: BillingActorRole;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  static fromEntity(payment: SubscriptionPayment): SubscriptionPaymentDto {
    return SubscriptionPaymentDto.fill(new SubscriptionPaymentDto(), payment);
  }

  protected static fill<T extends SubscriptionPaymentDto>(
    dto: T,
    payment: SubscriptionPayment,
  ): T {
    return Object.assign(dto, {
      id: payment.id,
      number: payment.number,
      displayNumber: PaymentReference.format(payment.number),
      purpose: payment.purpose,
      planName: payment.planName,
      billingPeriod: payment.billingPeriod,
      addonKind: payment.addonKind,
      addonDialogs: payment.addonDialogs,
      title: payment.title,
      countryCode: payment.countryCode,
      currency: payment.currency,
      amount: MoneyUtils.format(payment.amount),
      source: payment.source,
      status: payment.status,
      method: payment.method,
      reference: payment.reference,
      failureReason: payment.failureReason,
      ownerComment: payment.ownerComment,
      expiresAt: payment.expiresAt,
      paidAt: payment.paidAt,
      periodStart: payment.periodStart,
      periodEnd: payment.periodEnd,
      createdByRole: payment.createdByRole,
      createdAt: payment.createdAt,
    });
  }
}
