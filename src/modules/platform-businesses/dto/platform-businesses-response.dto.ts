import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { PlatformBusinessDto } from './platform-business.dto.js';

export class PlatformBusinessesResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => PlatformBusinessDto, isArray: true })
  items: PlatformBusinessDto[];

  constructor(
    items: PlatformBusinessDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
