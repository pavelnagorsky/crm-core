import { ApiProperty } from '@nestjs/swagger';
import { BookingClientNoticeDto } from './booking-client-notice.dto.js';
import { PendingNotice } from '../../client-notifications/interfaces/pending-notice.interface.js';

export class BookingCancelPreviewResponseDto {
  @ApiProperty({ type: () => BookingClientNoticeDto, nullable: true })
  clientNotice: BookingClientNoticeDto | null;

  static fromNotice(
    notice: PendingNotice | null,
  ): BookingCancelPreviewResponseDto {
    return Object.assign(new BookingCancelPreviewResponseDto(), {
      clientNotice: BookingClientNoticeDto.fromNotice(notice),
    });
  }
}
