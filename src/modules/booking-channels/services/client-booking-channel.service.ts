import { Injectable } from '@nestjs/common';
import { Booking, BookingVisibility } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BOOKING_FORM_COLUMNS_SELECT } from '../constants/booking-form-columns.select.js';
import { ClientBookingChannel } from '../interfaces/client-booking-channel.interface.js';
import { BookingFormColumns } from '../interfaces/booking-form-columns.interface.js';
import { BookingPageLinksService } from './booking-page-links.service.js';
import {
  resolveBookingFormTheme,
  resolveBookingPresetTheme,
} from '../rendering/booking-form.js';
import { DEFAULT_BOOKING_PALETTE_ID } from '../rendering/booking-palette.presets.js';

/**
 * The channel a guest booking screen follows: the page or widget the guest booked through gives
 * the colors; «Записаться снова» leads to the location in that page while it is published and the
 * location is in it, else to the link of the location (its own page, else the network page). A
 * booking from the cabinet takes the colors of that page.
 */
@Injectable()
export class ClientBookingChannelService {
  constructor(
    private readonly db: DatabaseService,
    private readonly links: BookingPageLinksService,
  ) {}

  async resolve(
    booking: Pick<Booking, 'locationId' | 'bookingPageId' | 'bookingWidgetId'>,
    visibility: BookingVisibility,
  ): Promise<ClientBookingChannel> {
    const [page, widget, ownPath] = await Promise.all([
      booking.bookingPageId
        ? this.db.bookingPage.findUnique({
            where: { id: booking.bookingPageId },
            select: BOOKING_FORM_COLUMNS_SELECT,
          })
        : null,
      booking.bookingWidgetId
        ? this.db.bookingWidget.findUnique({
            where: { id: booking.bookingWidgetId },
            select: BOOKING_FORM_COLUMNS_SELECT,
          })
        : null,
      booking.bookingPageId ? this.links.pathFor(booking.bookingPageId, booking.locationId) : null,
    ]);
    const fallback = ownPath
      ? null
      : (await this.links.pathsByLocation([booking.locationId])).get(booking.locationId);
    const fallbackForm =
      page || widget || !fallback
        ? null
        : await this.db.bookingPage.findUnique({
            where: { id: fallback.pageId },
            select: BOOKING_FORM_COLUMNS_SELECT,
          });
    const form: BookingFormColumns | null = page ?? widget ?? fallbackForm;
    return {
      bookingPagePath:
        visibility === BookingVisibility.PUBLIC ? (ownPath ?? fallback?.path ?? null) : null,
      theme: form
        ? resolveBookingFormTheme(form)
        : resolveBookingPresetTheme(DEFAULT_BOOKING_PALETTE_ID),
      showStaff: form?.showStaff ?? true,
      showResources: form?.showResources ?? false,
    };
  }
}
