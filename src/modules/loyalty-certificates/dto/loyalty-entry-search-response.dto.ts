import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { LoyaltyEntryDto } from './loyalty-entry.dto.js';

export class LoyaltyEntrySearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => LoyaltyEntryDto, isArray: true })
  items: LoyaltyEntryDto[];

  constructor(
    items: LoyaltyEntryDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
