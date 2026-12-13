import { ApiProperty } from '@nestjs/swagger';
import { ClientLinkResponseDto } from '../../bookings/dto/client-link-response.dto.js';
import { ClientBookingResponseDto } from './client-booking-response.dto.js';

export class PublicBookingCreatedResponseDto extends ClientLinkResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: () => ClientBookingResponseDto })
  booking: ClientBookingResponseDto;

  @ApiProperty({
    type: Boolean,
    description:
      'The guest gets the booking link: an email is given, or the SMS about the booking with {link} goes out',
  })
  manageLinkSent: boolean;
}
