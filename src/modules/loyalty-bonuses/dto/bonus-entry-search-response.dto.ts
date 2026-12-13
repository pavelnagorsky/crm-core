import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { BonusEntryDto } from './bonus-entry.dto.js';

export class BonusEntrySearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => BonusEntryDto, isArray: true })
  items: BonusEntryDto[];

  constructor(items: BonusEntryDto[], page: number, pageSize: number, totalItems: number) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
