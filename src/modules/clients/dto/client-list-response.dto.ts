import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { ClientListItemDto } from './client-list-item.dto.js';

export class ClientListResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => ClientListItemDto, isArray: true })
  items: ClientListItemDto[];

  constructor(
    items: ClientListItemDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
