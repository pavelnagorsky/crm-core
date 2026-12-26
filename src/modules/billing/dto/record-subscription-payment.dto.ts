import { ApiProperty } from '@nestjs/swagger';
import { Matches, MaxLength } from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { RecordedPaymentDto } from './recorded-payment.dto.js';

/** «Записать оплату»: a payment without a request, applied at once. */
export class RecordSubscriptionPaymentDto extends RecordedPaymentDto {
  @ApiProperty({ example: 'team', maxLength: 50 })
  @TrimString()
  @Matches(regularExpressions.billingPlanCode)
  @MaxLength(50)
  planCode: string;
}
