import { ApiProperty } from '@nestjs/swagger';
import { PendingNotice } from '../../client-notifications/interfaces/pending-notice.interface.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { BookingClientNoticeDto } from './booking-client-notice.dto.js';

export class BookingWriteResponseDto extends IdResponseDto {
  @ApiProperty({
    type: () => BookingClientNoticeDto,
    nullable: true,
    description:
      'The email this change queued for the client; null when the client will not be emailed',
  })
  clientNotice: BookingClientNoticeDto | null;

  @ApiProperty({
    type: Number,
    description: 'Version of the booking after this change; the next change sends it as expectedVersion',
  })
  version: number;

  static fromBooking(
    booking: { id: string },
    clientNotice: PendingNotice | null,
    version: number,
  ): BookingWriteResponseDto {
    return Object.assign(new BookingWriteResponseDto(), {
      id: booking.id,
      version,
      clientNotice: BookingClientNoticeDto.fromNotice(clientNotice),
    });
  }
}
