import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../../shared/dto/pagination-response.dto.js';
import { PaymentLinkDto } from './payment-link.dto.js';

export class PaymentLinksResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => PaymentLinkDto, isArray: true })
  items: PaymentLinkDto[];

  constructor(
    items: PaymentLinkDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
