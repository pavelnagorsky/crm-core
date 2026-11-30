import { ApiProperty } from '@nestjs/swagger';
import { ClientHistoryCounts } from '../interfaces/client-history-counts.interface.js';
import { ClientHistoryLocationDto } from './client-history-location.dto.js';

export class ClientHistorySummaryResponseDto {
  @ApiProperty({ type: Number })
  bookings: number;

  @ApiProperty({ type: Number })
  sales: number;

  @ApiProperty({ type: Number })
  products: number;

  @ApiProperty({ type: Number })
  payments: number;

  @ApiProperty({
    type: () => ClientHistoryLocationDto,
    isArray: true,
    description: 'Locations where the client has bookings, sales or payments',
  })
  locations: ClientHistoryLocationDto[];

  static fromCounts(
    counts: ClientHistoryCounts,
  ): ClientHistorySummaryResponseDto {
    return Object.assign(new ClientHistorySummaryResponseDto(), {
      bookings: counts.bookings,
      sales: counts.sales,
      products: counts.products,
      payments: counts.payments,
      locations: counts.locations.map(ClientHistoryLocationDto.fromLocation),
    });
  }
}
