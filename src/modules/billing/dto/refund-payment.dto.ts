import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentRefundAccess, PaymentRefundReason } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import {
  IsPositivePrice,
  IsPrice,
} from '../../../shared/decorators/is-price.decorator.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import {
  PreviewRefundRequestDto,
  REFUND_REASONS,
} from './preview-refund-request.dto.js';

export class RefundPaymentDto extends PreviewRefundRequestDto {
  @ApiProperty({
    enum: PaymentRefundReason,
    enumName: 'PaymentRefundReason',
    description: 'As of the preview, without OUTSIDE',
  })
  @IsIn(
    REFUND_REASONS.filter((reason) => reason !== PaymentRefundReason.OUTSIDE),
  )
  declare reason: PaymentRefundReason;

  @ApiProperty({
    format: 'uuid',
    description: 'New key per action, reused for retries',
  })
  @IsUUID()
  idempotencyKey: string;

  @ApiProperty({
    enum: PaymentRefundAccess,
    enumName: 'PaymentRefundAccess',
    description: 'One of the outcomes of the preview',
  })
  @IsEnum(PaymentRefundAccess)
  access: PaymentRefundAccess;

  @IsPositivePrice()
  amount: string;

  @IsPrice()
  shownAmount: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    description:
      '`endsAfter` of the chosen outcome, as it was shown; absent: it was null',
  })
  @IsOptional()
  @IsDateString()
  shownEndsAfter?: string;

  @ApiPropertyOptional({
    maxLength: 2000,
    description: 'Required when the amount is not the one of the preview',
  })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;

  @ApiPropertyOptional({
    maxLength: 255,
    description:
      'Number of the document; required when `isByHand` of the preview is true',
  })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reference?: string;
}
