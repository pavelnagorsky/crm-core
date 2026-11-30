import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PaymentMethod } from '../../../payments/enums/payment-method.enum.js';
import { PaymentType } from '../../../payments/enums/payment-type.enum.js';
import { ClientPaymentRow } from '../../../payments/interfaces/client-payment-row.interface.js';
import { ClientHistoryEntry } from '../interfaces/client-history-entry.interface.js';
import { ClientHistoryRowDto } from './client-history-row.dto.js';

export class ClientPaymentHistoryItemDto extends ClientHistoryRowDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'Payment record' })
  id: string;

  @ApiProperty({ type: Date })
  occurredAt: Date;

  @ApiProperty({ enum: PaymentType, enumName: 'PaymentType' })
  type: PaymentType;

  @ApiProperty({ enum: PaymentMethod, enumName: 'PaymentMethod' })
  method: PaymentMethod;

  @ApiPrice({ description: 'Positive, for a refund too' })
  amount: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  bookingId: string | null;

  @ApiProperty({ type: Date, nullable: true })
  bookingStartAt: Date | null;

  @ApiProperty({ type: String, format: 'uuid' })
  orderId: string;

  @ApiProperty({ type: Date })
  orderOccurredAt: Date;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Confirmed lines of the order',
  })
  titles: string[];

  static fromEntry(
    entry: ClientHistoryEntry<ClientPaymentRow>,
  ): ClientPaymentHistoryItemDto {
    const { row } = entry;
    return Object.assign(new ClientPaymentHistoryItemDto(), {
      ...ClientHistoryRowDto.place(entry),
      id: row.id,
      occurredAt: row.occurredAt,
      type: row.type,
      method: row.method,
      amount: MoneyUtils.format(row.amount),
      bookingId: row.bookingId,
      bookingStartAt: row.bookingStartAt,
      orderId: row.orderId,
      orderOccurredAt: row.orderOccurredAt,
      titles: row.titles,
    });
  }
}
