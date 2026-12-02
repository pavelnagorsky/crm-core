import { ApiProperty } from '@nestjs/swagger';
import { ClientNoticeType } from '@prisma/client';
import { ClientNoticeState } from '../interfaces/client-notice-state.interface.js';

/** A notice to the client (email and SMS) that waits out the undo window after a staff change. */
export class BookingClientNoticeDto {
  @ApiProperty({
    enum: ClientNoticeType,
    description:
      'CREATED: the booking confirmation; RESCHEDULED: the new time after staff moved it; CANCELLED: staff cancelled it',
  })
  type: ClientNoticeType;

  @ApiProperty({
    type: Date,
    description:
      'When the notice goes out, UTC: the undo window, moved to 9:00 of the location when it ends at night (21:00-9:00). Moving the booking back, or restoring a cancelled one, before then cancels it',
  })
  sendAt: Date;

  static fromBooking(
    booking: ClientNoticeState,
  ): BookingClientNoticeDto | null {
    if (!booking.clientNoticeAt || !booking.clientNoticeType) return null;
    return Object.assign(new BookingClientNoticeDto(), {
      type: booking.clientNoticeType,
      sendAt: booking.clientNoticeAt,
    });
  }
}
