import { ApiProperty } from '@nestjs/swagger';
import { PaymentNextActionType } from '../enums/payment-next-action-type.enum.js';

/** Online provider: send the user to the payment page with a form. */
export class FormPostNextActionDto {
  @ApiProperty({ enum: [PaymentNextActionType.FORM_POST] })
  type: PaymentNextActionType.FORM_POST;

  @ApiProperty({ format: 'uri' })
  url: string;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  fields: Record<string, string>;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt: Date;
}
