import { ApiProperty } from '@nestjs/swagger';
import { BookingClientNoticeDto } from './booking-client-notice.dto.js';
import { BookingClientNotice } from '@prisma/client';

export class BookingCancelPreviewResponseDto {
  @ApiProperty({ type: () => BookingClientNoticeDto, nullable: true })
  clientNotice: BookingClientNoticeDto | null;

  static fromNotice(
    notice: Pick<BookingClientNotice, 'type' | 'sendAt'> | null,
  ): BookingCancelPreviewResponseDto {
    return Object.assign(new BookingCancelPreviewResponseDto(), {
      clientNotice: BookingClientNoticeDto.fromNotice(notice),
    });
  }
}
