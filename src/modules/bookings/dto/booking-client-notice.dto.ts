import { ApiProperty } from '@nestjs/swagger';
import { BookingClientNoticeType } from '@prisma/client';
import { ClientNoticeChannel } from '../../client-notifications/enums/client-notice-channel.enum.js';
import { PendingNotice } from '../../client-notifications/interfaces/pending-notice.interface.js';

/** A notice to the client (the email and one message) that waits out the undo window after a staff change. */
export class BookingClientNoticeDto {
  @ApiProperty({
    enum: BookingClientNoticeType,
    description:
      'CREATED: the booking confirmation; RESCHEDULED: the new time after staff moved it; CANCELLED: staff cancelled it; STAFF_CHANGED: another person leads the group session',
  })
  type: BookingClientNoticeType;

  @ApiProperty({
    type: Date,
    description:
      'When the notice goes out, UTC: the undo window, moved to 9:00 of the location when it ends at night (21:00-9:00); the bot tells at night too, without a sound. Moving the booking back, or restoring a cancelled one, before then cancels it',
  })
  sendAt: Date;

  @ApiProperty({
    enum: ClientNoticeChannel,
    enumName: 'ClientNoticeChannel',
    nullable: true,
    description:
      'Where it goes beside the email: the bot of the salon when the client is there, else SMS; null - neither, the email at most',
  })
  channel: ClientNoticeChannel | null;

  static fromNotice(
    notice: PendingNotice | null,
  ): BookingClientNoticeDto | null {
    if (!notice) return null;
    return Object.assign(new BookingClientNoticeDto(), {
      type: notice.type,
      sendAt: notice.sendAt,
      channel: notice.channel,
    });
  }
}
