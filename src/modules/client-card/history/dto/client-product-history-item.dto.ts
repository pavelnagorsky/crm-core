import { ApiProperty } from '@nestjs/swagger';
import { ProductUnit } from '@prisma/client';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { QuantityUtils } from '../../../../shared/quantity/quantity.utils.js';
import { ClientProductRow } from '../../../orders/interfaces/client-product-row.interface.js';
import { ClientHistoryEntry } from '../interfaces/client-history-entry.interface.js';
import { ClientHistoryRowDto } from './client-history-row.dto.js';

export class ClientProductHistoryItemDto extends ClientHistoryRowDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'Order line' })
  id: string;

  @ApiProperty({
    type: Date,
    description:
      'Start of the visit for a product of a completed visit, the date of the order otherwise',
  })
  occurredAt: Date;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String, format: 'decimal' })
  quantity: string;

  @ApiProperty({ enum: ProductUnit, enumName: 'ProductUnit', nullable: true })
  unit: ProductUnit | null;

  @ApiProperty({ type: String, format: 'decimal' })
  returnedQuantity: string;

  @ApiPrice({ description: 'Money of the returned part' })
  returned: string;

  @ApiPrice({ description: 'Line total minus returns' })
  amount: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The completed visit the product was sold in; null for a sale',
  })
  bookingId: string | null;

  @ApiProperty({ type: String, format: 'uuid' })
  orderId: string;

  static fromEntry(
    entry: ClientHistoryEntry<ClientProductRow>,
  ): ClientProductHistoryItemDto {
    const { row } = entry;
    return Object.assign(new ClientProductHistoryItemDto(), {
      ...ClientHistoryRowDto.place(entry),
      id: row.id,
      occurredAt: row.occurredAt,
      title: row.title,
      quantity: QuantityUtils.format(row.quantity),
      unit: row.unit,
      returnedQuantity: QuantityUtils.format(row.returnedQuantity),
      returned: MoneyUtils.format(row.returned),
      amount: MoneyUtils.format(row.amount),
      bookingId: row.bookingId,
      orderId: row.orderId,
    });
  }
}
