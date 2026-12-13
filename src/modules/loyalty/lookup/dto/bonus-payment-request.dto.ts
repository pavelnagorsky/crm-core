import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/** The visit or the sale whose payment window asks about bonuses; one of them is required. */
export class BonusPaymentRequestDto {
  @ApiPropertyOptional({ type: String, format: 'uuid', description: 'The sale (or visit order) to pay.' })
  @IsOptional()
  @IsUUID()
  orderId?: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', description: 'The visit to pay; wins over orderId.' })
  @IsOptional()
  @IsUUID()
  bookingId?: string;
}
