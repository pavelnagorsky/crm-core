import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../../shared/dto/pagination-response.dto.js';
import { ClientHistoryTotalDto } from './client-history-total.dto.js';
import { ClientSaleHistoryItemDto } from './client-sale-history-item.dto.js';

export class ClientSaleHistoryResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => ClientSaleHistoryItemDto, isArray: true })
  items: ClientSaleHistoryItemDto[];

  @ApiProperty({
    type: () => ClientHistoryTotalDto,
    isArray: true,
    description: 'Sales of the filter without voided ones, by currency',
  })
  totals: ClientHistoryTotalDto[];

  constructor(
    items: ClientSaleHistoryItemDto[],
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
