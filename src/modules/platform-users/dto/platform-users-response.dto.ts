import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { PlatformUserDto } from './platform-user.dto.js';

export class PlatformUsersResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => PlatformUserDto, isArray: true })
  items: PlatformUserDto[];

  constructor(
    items: PlatformUserDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
