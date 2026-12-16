import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';
import { LocationOpennessService } from './location-openness.service.js';

export function publishedAtFor(status: BookingChannelStatus): Date | null {
  return status === BookingChannelStatus.PUBLISHED ? new Date() : null;
}

const BLOCKER_ERROR: Record<BookingPublishBlocker, ErrorCodeEntry> = {
  [BookingPublishBlocker.CLOSED]: ErrorCode.BOOKING_CHANNEL_CLOSED,
  [BookingPublishBlocker.NO_SERVICES]: ErrorCode.BOOKING_CHANNEL_NOT_BOOKABLE,
  [BookingPublishBlocker.NO_SCHEDULE]: ErrorCode.BOOKING_CHANNEL_NO_SCHEDULE,
};

/** The status change of a channel; publishing requires a location guests can book now. */
@Injectable()
export class BookingChannelPublishService {
  constructor(private readonly openness: LocationOpennessService) {}

  /** A location page or a widget: its own location must be open. */
  async assertTransition(
    locationId: string,
    current: BookingChannelStatus,
    next: BookingChannelStatus,
  ): Promise<void> {
    this.assertChanged(current, next);
    if (next !== BookingChannelStatus.PUBLISHED) return;
    const blockers = await this.openness.publishBlockers([locationId]);
    // An inactive location is absent from the map: it is closed. Null means open.
    const blocker = blockers.has(locationId)
      ? blockers.get(locationId)!
      : BookingPublishBlocker.CLOSED;
    if (blocker)
      throw new AppException(BLOCKER_ERROR[blocker], HttpStatus.CONFLICT);
  }

  /** A network page: at least one of its locations must be open. */
  async assertNetworkTransition(
    memberIds: readonly string[],
    current: BookingChannelStatus,
    next: BookingChannelStatus,
  ): Promise<void> {
    this.assertChanged(current, next);
    if (next !== BookingChannelStatus.PUBLISHED) return;
    if ((await this.openness.openLocationIds(memberIds)).size === 0)
      throw new AppException(
        ErrorCode.BOOKING_CHANNEL_NOT_BOOKABLE,
        HttpStatus.CONFLICT,
      );
  }

  private assertChanged(
    current: BookingChannelStatus,
    next: BookingChannelStatus,
  ): void {
    if (current === next)
      throw new AppException(
        ErrorCode.BOOKING_CHANNEL_STATUS_ALREADY_SET,
        HttpStatus.CONFLICT,
      );
  }
}
