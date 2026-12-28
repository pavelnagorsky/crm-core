import { ApiProperty } from '@nestjs/swagger';
import { SubscriptionPaymentStatus } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';

export class PlatformFoundPaymentDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'KL-000123' })
  displayNumber: string;

  @ApiProperty({ format: 'uuid' })
  brandId: string;

  @ApiProperty({ type: String, nullable: true })
  businessName: string | null;

  @ApiProperty({
    enum: SubscriptionPaymentStatus,
    enumName: 'SubscriptionPaymentStatus',
  })
  status: SubscriptionPaymentStatus;

  @ApiPrice()
  amount: string;

  @ApiProperty()
  currency: string;
}
