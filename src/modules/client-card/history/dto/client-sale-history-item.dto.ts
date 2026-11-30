import { ApiProperty } from '@nestjs/swagger';
import { OrderStatus } from '@prisma/client';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientSaleRow } from '../../../orders/interfaces/client-sale-row.interface.js';
import { ClientHistoryEntry } from '../interfaces/client-history-entry.interface.js';
import { ClientHistoryRowDto } from './client-history-row.dto.js';
import { ClientPaymentDto } from './client-payment.dto.js';
import { ClientSaleItemDto } from './client-sale-item.dto.js';

export class ClientSaleHistoryItemDto extends ClientHistoryRowDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Date })
  occurredAt: Date;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status: OrderStatus;

  @ApiProperty({ type: () => ClientSaleItemDto, isArray: true })
  items: ClientSaleItemDto[];

  @ApiProperty({ type: String, isArray: true })
  sellers: string[];

  @ApiProperty({ type: () => ClientPaymentDto, nullable: true })
  payment: ClientPaymentDto | null;

  @ApiPrice({
    description: 'Sold products minus returns; 0.00 for a voided sale',
  })
  amount: string;

  @ApiPrice({ description: 'Money of the returned products' })
  returned: string;

  static fromEntry(
    entry: ClientHistoryEntry<ClientSaleRow>,
  ): ClientSaleHistoryItemDto {
    const { row } = entry;
    return Object.assign(new ClientSaleHistoryItemDto(), {
      ...ClientHistoryRowDto.place(entry),
      id: row.id,
      occurredAt: row.occurredAt,
      status: row.status,
      items: row.items.map(ClientSaleItemDto.fromItem),
      sellers: row.sellers,
      payment: ClientPaymentDto.fromSummary(row.payment),
      amount: MoneyUtils.format(row.amount),
      returned: MoneyUtils.format(row.returned),
    });
  }
}
