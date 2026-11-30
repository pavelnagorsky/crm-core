import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../../shared/dto/pagination-response.dto.js';
import { ClientHistoryTotalDto } from './client-history-total.dto.js';
import { ClientPaymentHistoryItemDto } from './client-payment-history-item.dto.js';

export class ClientPaymentHistoryResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => ClientPaymentHistoryItemDto, isArray: true })
  items: ClientPaymentHistoryItemDto[];

  @ApiProperty({
    type: () => ClientHistoryTotalDto,
    isArray: true,
    description: 'Payments minus refunds of the filter, by currency',
  })
  totals: ClientHistoryTotalDto[];

  constructor(
    items: ClientPaymentHistoryItemDto[],
    totals: ClientHistoryTotalDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
    this.totals = totals;
  }
}
