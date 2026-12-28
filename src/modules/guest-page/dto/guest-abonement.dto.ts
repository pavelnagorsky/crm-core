import { ApiProperty } from '@nestjs/swagger';
import { PublicLoyaltyAbonementDto } from '../../loyalty-public/dto/public-loyalty-abonement.dto.js';

export class GuestAbonementDto extends PublicLoyaltyAbonementDto {
  @ApiProperty({
    type: Number,
    description: 'Visits held by upcoming bookings, not in remaining',
  })
  reserved: number;

  @ApiProperty({
    type: String,
    isArray: true,
    nullable: true,
    description: 'Where it works; null - in every location of the business',
  })
  locationIds: string[] | null;
}
