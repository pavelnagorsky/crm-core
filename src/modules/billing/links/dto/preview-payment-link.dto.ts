import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BillingPeriod, SubscriptionPaymentPurpose } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { IsPositivePrice } from '../../../../shared/decorators/is-price.decorator.js';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { TrimString } from '../../../../shared/transforms/trim-string.transform.js';

const { PLAN, AI_CLIENT_BOOKING, OTHER } = SubscriptionPaymentPurpose;

const only =
  (...purposes: SubscriptionPaymentPurpose[]) =>
  ({ purpose }: PreviewPaymentLinkDto) =>
    purposes.includes(purpose);

export class PreviewPaymentLinkDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  brandId: string;

  @ApiProperty({
    enum: SubscriptionPaymentPurpose,
    enumName: 'SubscriptionPaymentPurpose',
  })
  @IsEnum(SubscriptionPaymentPurpose)
  purpose: SubscriptionPaymentPurpose;

  @ApiPropertyOptional({
    example: 'team',
    maxLength: 50,
    description: 'Required for PLAN',
  })
  @TrimString()
  @ValidateIf(only(PLAN))
  @Matches(regularExpressions.billingPlanCode)
  @MaxLength(50)
  planCode?: string;

  @ApiPropertyOptional({
    enum: BillingPeriod,
    enumName: 'BillingPeriod',
    description: 'Required for PLAN and the AI',
  })
  @ValidateIf(only(PLAN, AI_CLIENT_BOOKING))
  @IsEnum(BillingPeriod)
  billingPeriod?: BillingPeriod;

  @ApiPropertyOptional({
    example: 150,
    description: 'Dialogues a month. Required for the AI',
  })
  @ValidateIf(only(AI_CLIENT_BOOKING))
  @IsInt()
  @Min(1)
  @Max(100_000)
  dialogs?: number;

  @ApiPropertyOptional({
    maxLength: 200,
    description: 'What it is for, the payer sees it. Required for OTHER',
  })
  @TrimString()
  @ValidateIf(only(OTHER))
  @IsString()
  @Length(1, 200)
  title?: string;

  @ApiPrice({
    required: false,
    description: 'Required for OTHER; the rest has its own price',
  })
  @ValidateIf(only(OTHER))
  @IsPositivePrice()
  amount?: string;
}
