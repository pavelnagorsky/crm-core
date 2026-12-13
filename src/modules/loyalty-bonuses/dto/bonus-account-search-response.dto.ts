import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { BonusAccountListItemDto } from './bonus-account-list-item.dto.js';

export class BonusAccountSearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => BonusAccountListItemDto, isArray: true })
  items: BonusAccountListItemDto[];

  constructor(items: BonusAccountListItemDto[], page: number, pageSize: number, totalItems: number) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
