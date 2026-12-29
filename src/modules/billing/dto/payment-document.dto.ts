import { ApiProperty } from '@nestjs/swagger';
import { PaymentDocumentKind } from '@prisma/client';
import { PaymentDocumentsCalculator } from '../documents/compute/payment-documents.calculator.js';
import { PaymentWithMoney } from '../interfaces/payment-with-money.interface.js';

export class PaymentDocumentDto {
  @ApiProperty({
    enum: PaymentDocumentKind,
    enumName: 'PaymentDocumentKind',
    description:
      'CONFIRMATION: the money has come; ACT: the paid period is over; REFUND; RECEIPT: of the payment company',
  })
  kind: PaymentDocumentKind;

  @ApiProperty({
    format: 'uuid',
    description: 'With the kind it opens the file',
  })
  subjectId: string;

  @ApiProperty({ example: 'KL-000123-А' })
  number: string;

  @ApiProperty({ type: String, format: 'date-time' })
  issuedAt: Date;

  /** The documents the payment has a right to now. */
  static listOf(payment: PaymentWithMoney): PaymentDocumentDto[] {
    return PaymentDocumentsCalculator.list(payment, new Date()).map((ref) =>
      Object.assign(new PaymentDocumentDto(), ref),
    );
  }
}
