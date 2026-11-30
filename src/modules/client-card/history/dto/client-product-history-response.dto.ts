import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../../shared/dto/pagination-response.dto.js';
import { ClientHistoryTotalDto } from './client-history-total.dto.js';
import { ClientProductHistoryItemDto } from './client-product-history-item.dto.js';

export class ClientProductHistoryResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => ClientProductHistoryItemDto, isArray: true })
  items: ClientProductHistoryItemDto[];

  @ApiProperty({
    type: () => ClientHistoryTotalDto,
    isArray: true,
    description: 'Sold product lines of the filter, by currency',
  })
  totals: ClientHistoryTotalDto[];

  constructor(
    items: ClientProductHistoryItemDto[],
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
