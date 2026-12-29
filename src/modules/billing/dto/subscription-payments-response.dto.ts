import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { OwnerSubscriptionPaymentDto } from './owner-subscription-payment.dto.js';

export class SubscriptionPaymentsResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => OwnerSubscriptionPaymentDto, isArray: true })
  items: OwnerSubscriptionPaymentDto[];

  constructor(
    items: OwnerSubscriptionPaymentDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
