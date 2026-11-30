import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../../shared/dto/pagination-response.dto.js';
import { ClientBookingHistoryItemDto } from './client-booking-history-item.dto.js';
import { ClientHistoryTotalDto } from './client-history-total.dto.js';

export class ClientBookingHistoryResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => ClientBookingHistoryItemDto, isArray: true })
  items: ClientBookingHistoryItemDto[];

  @ApiProperty({
    type: () => ClientHistoryTotalDto,
    isArray: true,
    description: 'Completed bookings of the filter, by currency',
  })
  totals: ClientHistoryTotalDto[];

  constructor(
    items: ClientBookingHistoryItemDto[],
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
