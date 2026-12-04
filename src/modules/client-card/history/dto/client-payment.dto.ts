import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PaymentMethod } from '../../../payments/enums/payment-method.enum.js';
import { PaymentStatus } from '../../../payments/enums/payment-status.enum.js';
import { PaymentSummary } from '../../../payments/interfaces/payment-summary.interface.js';

export class ClientPaymentDto {
  @ApiProperty({ enum: PaymentStatus, enumName: 'PaymentStatus' })
  status: PaymentStatus;

  @ApiProperty({
    enum: PaymentMethod,
    enumName: 'PaymentMethod',
    isArray: true,
  })
  methods: PaymentMethod[];

  @ApiPrice({
    description:
      'Net of the marked cash, card and certificate parts; metadata for cash register reconciliation, not a debt',
  })
  paidAmount: string;

  static fromSummary(summary: PaymentSummary): ClientPaymentDto {
    return Object.assign(new ClientPaymentDto(), {
      status: summary.status,
      methods: summary.methods,
      paidAmount: MoneyUtils.format(summary.paidAmount),
    });
  }
}
