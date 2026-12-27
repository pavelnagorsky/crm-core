import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { BrandWithoutSubscriptionDto } from './brand-without-subscription.dto.js';

export class BrandsWithoutSubscriptionResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => BrandWithoutSubscriptionDto, isArray: true })
  items: BrandWithoutSubscriptionDto[];

  constructor(
    items: BrandWithoutSubscriptionDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
