import { ApiProperty } from '@nestjs/swagger';

/** The abonement line a service is paid with, as the guest reads «осталось 5 из 10». */
export class ClientBookingItemAbonementDto {
  @ApiProperty({
    type: Number,
    description:
      'Visits left on the line, those held by upcoming bookings (this one included) taken off',
  })
  remaining: number;

  @ApiProperty({ type: Number, description: 'Visits the line was sold with' })
  total: number;
}
