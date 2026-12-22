import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { AiConnectionItemDto } from './ai-connection-item.dto.js';

export class AdminAiConnectionsResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => AiConnectionItemDto, isArray: true })
  items: AiConnectionItemDto[];

  constructor(
    items: AiConnectionItemDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
