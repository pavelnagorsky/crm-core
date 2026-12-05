import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyMovementDto } from './loyalty-movement.dto.js';

/** The movement of certificates and abonements sold at the location, and both together. */
export class LoyaltyMovementsDto {
  @ApiProperty({ type: () => LoyaltyMovementDto })
  certificates: LoyaltyMovementDto;

  @ApiProperty({
    type: () => LoyaltyMovementDto,
    description:
      'Money by the value of the journal lines: sold, taken by visits, burnt, returned and voided.',
  })
  abonements: LoyaltyMovementDto;

  @ApiProperty({ type: () => LoyaltyMovementDto })
  total: LoyaltyMovementDto;
}
