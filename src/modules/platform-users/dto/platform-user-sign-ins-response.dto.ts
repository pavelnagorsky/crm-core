import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { PlatformUserSignInDto } from './platform-user-sign-in.dto.js';

export class PlatformUserSignInsResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => PlatformUserSignInDto, isArray: true })
  items: PlatformUserSignInDto[];

  constructor(
    items: PlatformUserSignInDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
