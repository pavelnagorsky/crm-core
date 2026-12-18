import { ApiProperty } from '@nestjs/swagger';
import { PendingNotice } from '../../client-notifications/interfaces/pending-notice.interface.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { BookingClientNoticeDto } from './booking-client-notice.dto.js';
import { BookingWriteWarning } from '../enums/booking-write-warning.enum.js';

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
    description:
      'Version of the booking after this change; the next change sends it as expectedVersion',
  })
  version: number;

  @ApiProperty({
    enum: BookingWriteWarning,
    enumName: 'BookingWriteWarning',
    isArray: true,
    description:
      'What the change did besides the request: CUSTOM_PRICE_RESET - a new line length reset its custom price',
  })
  warnings: BookingWriteWarning[];

  static fromBooking(
    booking: { id: string },
    clientNotice: PendingNotice | null,
    version: number,
    warnings: BookingWriteWarning[] = [],
  ): BookingWriteResponseDto {
    return Object.assign(new BookingWriteResponseDto(), {
      id: booking.id,
      version,
      clientNotice: BookingClientNoticeDto.fromNotice(clientNotice),
      warnings,
    });
  }
}
