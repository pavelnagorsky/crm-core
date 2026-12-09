import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { ExpiringAccountItemDto } from './expiring-account-item.dto.js';
import { ExpiryRemindSummaryDto } from './expiry-remind-summary.dto.js';

export class ExpiringResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => ExpiringAccountItemDto, isArray: true })
  items: ExpiringAccountItemDto[];

  @ApiProperty({ type: Number, description: 'Accounts in the whole list.' })
  count: number;

  @ApiProperty({ type: Number, description: 'Money left on the certificates of the list.' })
  certificatesAmount: number;

  @ApiProperty({ type: Number, description: 'Visits left on the abonements of the list.' })
  abonementVisits: number;

  @ApiProperty({ type: () => ExpiryRemindSummaryDto })
  remind: ExpiryRemindSummaryDto;

  constructor(
    items: ExpiringAccountItemDto[],
    page: number,
    pageSize: number,
    totals: {
      count: number;
      certificatesAmount: number;
      abonementVisits: number;
      remind: ExpiryRemindSummaryDto;
    },
  ) {
    super(page, pageSize, totals.count);
    this.items = items;
    this.count = totals.count;
    this.certificatesAmount = totals.certificatesAmount;
    this.abonementVisits = totals.abonementVisits;
    this.remind = totals.remind;
  }
}
