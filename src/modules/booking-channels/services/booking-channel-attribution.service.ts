import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingChannel } from '../../bookings/enums/booking-channel.enum.js';
import { ResolvedBookingChannel } from '../../bookings/interfaces/resolved-booking-channel.interface.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';

/**
 * The channel of a guest booking: a published page or widget with the booking location among its
 * locations (the anchor of a channel of one location). Whether booking is open there, the booking
 * itself checks.
 */
@Injectable()
export class BookingChannelAttributionService {
  constructor(private readonly db: DatabaseService) {}

  private memberWhere(locationId: string) {
    return {
      OR: [
        { locationId, location: ACTIVE_LOCATION_WHERE },
        { locations: { some: { locationId, location: ACTIVE_LOCATION_WHERE } } },
      ],
    };
  }

  async resolve(
    locationId: string,
    pageId: string | undefined,
    widgetId: string | undefined,
  ): Promise<ResolvedBookingChannel> {
    if (pageId && widgetId) {
      throw new AppException(
        ErrorCode.BOOKING_CHANNEL_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (pageId) {
      const page = await this.db.bookingPage.findFirst({
        where: {
          id: pageId,
          status: BookingChannelStatus.PUBLISHED,
          ...this.memberWhere(locationId),
        },
        select: { id: true },
      });
      if (!page)
        throw new AppException(
          ErrorCode.BOOKING_PAGE_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      return {
        channel: BookingChannel.PUBLIC_PAGE,
        bookingPageId: page.id,
        bookingWidgetId: null,
      };
    }
    if (widgetId) {
      const widget = await this.db.bookingWidget.findFirst({
        where: {
          id: widgetId,
          status: BookingChannelStatus.PUBLISHED,
          ...this.memberWhere(locationId),
        },
        select: { id: true },
      });
      if (!widget)
        throw new AppException(
          ErrorCode.BOOKING_WIDGET_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      return {
        channel: BookingChannel.WIDGET,
        bookingPageId: null,
        bookingWidgetId: widget.id,
      };
    }
    return {
      channel: BookingChannel.PUBLIC_PAGE,
      bookingPageId: null,
      bookingWidgetId: null,
    };
  }
}
