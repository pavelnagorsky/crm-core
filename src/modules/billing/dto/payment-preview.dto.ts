import { ApiProperty } from '@nestjs/swagger';
import { PaymentPreview } from '../interfaces/payment-preview.interface.js';

export class PaymentPreviewDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'End of the access to the plan after the payment, or of the paid months of the AI. Exclusive',
  })
  accessUntil: Date;

  @ApiProperty({
    type: String,
    format: 'date',
    description: 'Last day with access in the timezone of the business',
  })
  lastAccessDate: string;

  @ApiProperty({ type: String, format: 'date-time' })
  periodStart: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Paid period end, exclusive',
  })
  periodEnd: Date;

  static of(preview: PaymentPreview): PaymentPreviewDto {
    return Object.assign(new PaymentPreviewDto(), {
      accessUntil: preview.accessUntil,
      lastAccessDate: preview.lastAccessDate,
      periodStart: preview.periodStart,
      periodEnd: preview.periodEnd,
    });
  }
}
