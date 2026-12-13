import { Injectable } from '@nestjs/common';
import { Booking, BookingVisibility } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BOOKING_FORM_COLUMNS_SELECT } from '../constants/booking-form-columns.select.js';
import { ClientBookingChannel } from '../interfaces/client-booking-channel.interface.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { BookingFormColumns } from '../interfaces/booking-form-columns.interface.js';
import {
  resolveBookingFormTheme,
  resolveBookingPresetTheme,
} from '../rendering/booking-form.js';
import { DEFAULT_BOOKING_PALETTE_ID } from '../rendering/booking-palette.presets.js';

/**
 * The channel a guest booking screen follows: the page or widget the guest booked through gives
 * the colors; «Записаться снова» leads to that page while it is published, else to the earliest
 * published page of the location. A booking from the cabinet takes that page's colors.
 */
@Injectable()
export class ClientBookingChannelService {
  constructor(private readonly db: DatabaseService) {}

  async resolve(
    booking: Pick<Booking, 'locationId' | 'bookingPageId' | 'bookingWidgetId'>,
    visibility: BookingVisibility,
  ): Promise<ClientBookingChannel> {
    const [page, widget] = await Promise.all([
      booking.bookingPageId
        ? this.db.bookingPage.findUnique({
            where: { id: booking.bookingPageId },
            select: { ...BOOKING_FORM_COLUMNS_SELECT, slug: true, status: true },
          })
        : null,
      booking.bookingWidgetId
        ? this.db.bookingWidget.findUnique({
            where: { id: booking.bookingWidgetId },
            select: BOOKING_FORM_COLUMNS_SELECT,
          })
        : null,
    ]);
    const ownPage = page?.status === BookingChannelStatus.PUBLISHED ? page : null;
    const fallback = ownPage ? null : await this.firstPublishedPage(booking.locationId);
    const form: BookingFormColumns | null = page ?? widget ?? fallback;
    return {
      bookingPageSlug:
        visibility === BookingVisibility.PUBLIC
          ? (ownPage ?? fallback)?.slug ?? null
          : null,
      theme: form
        ? resolveBookingFormTheme(form)
        : resolveBookingPresetTheme(DEFAULT_BOOKING_PALETTE_ID),
      showStaff: form?.showStaff ?? true,
    };
  }

  private firstPublishedPage(locationId: string) {
    return this.db.bookingPage.findFirst({
      where: { locationId, status: BookingChannelStatus.PUBLISHED },
      select: { ...BOOKING_FORM_COLUMNS_SELECT, slug: true },
      orderBy: [{ publishedAt: 'asc' }, { createdAt: 'asc' }],
    });
  }
}
