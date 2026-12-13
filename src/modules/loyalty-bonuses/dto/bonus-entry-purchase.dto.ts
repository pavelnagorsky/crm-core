import { ApiProperty } from '@nestjs/swagger';
import { ApiPercent, ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { LoyaltyPurchaseSource } from '../enums/loyalty-purchase-source.enum.js';

export class BonusEntryPurchaseDto {
  @ApiProperty({ enum: LoyaltyPurchaseSource, enumName: 'LoyaltyPurchaseSource' })
  source: LoyaltyPurchaseSource;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  bookingId: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'A sale without a visit.' })
  orderId: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;

  @ApiProperty({ type: String, isArray: true, description: 'Titles of the confirmed lines.' })
  titles: string[];

  @ApiPrice()
  spendAmount: string;

  @ApiProperty({ type: String, nullable: true, description: 'Snapshot of the level at the first activation.' })
  levelName: string | null;

  @ApiPercent({ nullable: true })
  servicesPercent: string | null;

  @ApiPercent({ nullable: true })
  productsPercent: string | null;
}
