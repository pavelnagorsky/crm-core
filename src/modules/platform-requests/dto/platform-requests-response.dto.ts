import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { PlatformRequestDto } from './platform-request.dto.js';

export class PlatformRequestsResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => PlatformRequestDto, isArray: true })
  items: PlatformRequestDto[];

  constructor(
    items: PlatformRequestDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
