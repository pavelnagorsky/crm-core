import { ApiProperty } from '@nestjs/swagger';

export class OpenedBookingPlaceDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Of the booking: the talk goes on in its business',
  })
  locationId: string;
}
