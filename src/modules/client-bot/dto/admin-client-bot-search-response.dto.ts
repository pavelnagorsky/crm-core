import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { AdminClientBotDto } from './admin-client-bot.dto.js';

export class AdminClientBotSearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => AdminClientBotDto, isArray: true })
  items: AdminClientBotDto[];

  constructor(
    items: AdminClientBotDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
