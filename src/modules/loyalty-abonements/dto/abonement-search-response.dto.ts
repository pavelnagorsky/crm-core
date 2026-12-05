import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { AbonementListItemDto } from './abonement-list-item.dto.js';

export class AbonementSearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => AbonementListItemDto, isArray: true })
  items: AbonementListItemDto[];

  constructor(
    items: AbonementListItemDto[],
    page: number,
    pageSize: number,
    totalItems: number,
    isExport = false,
  ) {
    super(page, pageSize, totalItems, isExport);
    this.items = items;
  }
}
