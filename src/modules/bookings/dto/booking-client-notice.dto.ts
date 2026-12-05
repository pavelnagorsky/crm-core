import { ApiProperty } from '@nestjs/swagger';
import { BookingClientNotice, BookingClientNoticeType } from '@prisma/client';

/** A notice to the client (email and SMS) that waits out the undo window after a staff change. */
export class BookingClientNoticeDto {
  @ApiProperty({
    enum: BookingClientNoticeType,
    description:
      'CREATED: the booking confirmation; RESCHEDULED: the new time after staff moved it; CANCELLED: staff cancelled it',
  })
  type: BookingClientNoticeType;

  @ApiProperty({
    type: Date,
    description:
      'When the notice goes out, UTC: the undo window, moved to 9:00 of the location when it ends at night (21:00-9:00). Moving the booking back, or restoring a cancelled one, before then cancels it',
  })
  sendAt: Date;

  static fromNotice(
    notice: Pick<BookingClientNotice, 'type' | 'sendAt'> | null,
  ): BookingClientNoticeDto | null {
    if (!notice) return null;
    return Object.assign(new BookingClientNoticeDto(), {
      type: notice.type,
      sendAt: notice.sendAt,
    });
  }
}
