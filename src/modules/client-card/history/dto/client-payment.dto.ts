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
      'Still to be paid; non-zero only for NOT_SPECIFIED and UNDERPAID',
  })
  unpaid: string;

  static fromSummary(summary: PaymentSummary): ClientPaymentDto {
    return Object.assign(new ClientPaymentDto(), {
      status: summary.status,
      methods: summary.methods,
      unpaid: MoneyUtils.format(summary.unpaid),
    });
  }
}
