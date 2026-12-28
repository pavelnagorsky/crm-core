import { ApiProperty } from '@nestjs/swagger';

export class PublicLoyaltyAbonementDto {
  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({
    type: Number,
    description:
      'Free visits on the counters that work where the guest looks (the location of the booking, every location on «Мои записи»): balance minus the visits held by upcoming bookings',
  })
  remaining: number;

  @ApiProperty({
    type: Number,
    description: 'Visits sold on those counters',
  })
  total: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2027-05-24',
    description: 'Last day; null while the term has not started',
  })
  validUntil: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-20',
    description:
      'Last day of the freeze that covers today; null when not frozen',
  })
  frozenUntil: string | null;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Services the abonement covers there',
  })
  services: string[];
}
