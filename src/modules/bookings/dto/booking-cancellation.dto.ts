import { ApiProperty } from '@nestjs/swagger';
import { Booking, BookingStatusStep, CancelledBy } from '@prisma/client';
import { BookingCancellationVia } from '../enums/booking-cancellation-via.enum.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { CancellationInitiator } from '../enums/cancellation-initiator.enum.js';

/** The cancellation of a cancelled visit: when, who decided, how and why. */
export class BookingCancellationDto {
  @ApiProperty({ type: String, format: 'date-time' })
  at: string;

  @ApiProperty({
    enum: CancellationInitiator,
    enumName: 'CancellationInitiator',
    description: 'Who decided to cancel: the client or the salon',
  })
  initiator: CancellationInitiator;

  @ApiProperty({
    enum: BookingCancellationVia,
    enumName: 'BookingCancellationVia',
    description:
      'CLIENT_LINK: the client cancelled by the link from the SMS or email; STAFF: in the cabinet',
  })
  via: BookingCancellationVia;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Who cancelled it, from the status path',
  })
  actorName: string | null;

  @ApiProperty({ type: String, nullable: true })
  reason: string | null;

  /** Null unless the visit is cancelled. */
  static fromBooking(
    booking: Pick<
      Booking,
      | 'status'
      | 'cancelledAt'
      | 'cancelledBy'
      | 'cancellationInitiator'
      | 'cancellationReason'
    >,
    steps: readonly BookingStatusStep[],
  ): BookingCancellationDto | null {
    if (booking.status !== BookingStatus.CANCELLED || !booking.cancelledAt)
      return null;
    const byClientLink = booking.cancelledBy === CancelledBy.CLIENT;
    const step = steps.findLast(
      (item) => item.status === BookingStatus.CANCELLED,
    );
    return Object.assign(new BookingCancellationDto(), {
      at: booking.cancelledAt.toISOString(),
      initiator:
        (booking.cancellationInitiator as CancellationInitiator | null) ??
        (byClientLink
          ? CancellationInitiator.CLIENT
          : CancellationInitiator.SALON),
      via: byClientLink
        ? BookingCancellationVia.CLIENT_LINK
        : BookingCancellationVia.STAFF,
      actorName: step?.actorName ?? null,
      reason: booking.cancellationReason,
    });
  }
}
