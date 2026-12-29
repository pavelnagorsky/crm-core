import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AiAddonPaymentKind,
  BillingPeriod,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

/** A service of ours has no term to show. */
const WITH_TERM = [
  SubscriptionPaymentPurpose.PLAN,
  SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
];

const forPlan = ({ purpose }: PreviewRecordedPaymentDto) =>
  purpose === SubscriptionPaymentPurpose.PLAN;
const forAi = (dto: PreviewRecordedPaymentDto) => !forPlan(dto);

/** The fields of «Записать оплату» that the new end depends on. */
export class PreviewRecordedPaymentDto {
  @ApiProperty({
    enum: WITH_TERM,
  })
  @IsIn(WITH_TERM)
  purpose: SubscriptionPaymentPurpose;

  @ApiPropertyOptional({
    example: 'team',
    maxLength: 50,
    description: 'Required for PLAN',
  })
  @TrimString()
  @ValidateIf(forPlan)
  @Matches(regularExpressions.billingPlanCode)
  @MaxLength(50)
  planCode?: string;

  @ApiPropertyOptional({
    enum: AiAddonPaymentKind,
    enumName: 'AiAddonPaymentKind',
    description: 'Required for the AI',
  })
  @ValidateIf(forAi)
  @IsEnum(AiAddonPaymentKind)
  kind?: AiAddonPaymentKind;

  @ApiPropertyOptional({
    example: 150,
    description: 'Dialogues a month. Required for the AI',
  })
  @ValidateIf(forAi)
  @IsInt()
  @Min(1)
  @Max(100_000)
  dialogs?: number;

  @ApiProperty({
    enum: BillingPeriod,
    enumName: 'BillingPeriod',
    description: 'Not used for a bigger pack of the AI',
  })
  @IsEnum(BillingPeriod)
  billingPeriod: BillingPeriod;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When the money was paid; not in the future',
  })
  @IsDateString()
  paidAt: string;
}
