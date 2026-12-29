import { Injectable, NotFoundException } from '@nestjs/common';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingHistoryReadService } from '../../bookings/services/read/booking-history-read.service.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import { RepeatedVisit } from '../interfaces/repeated-visit.interface.js';
import { performersOf } from '../rules/draft-services.js';

/** Visits that are booked once more. */
@Injectable()
export class DraftVisits {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly history: BookingHistoryReadService,
  ) {}

  /** The booking of «Записать ещё раз»; 404 for one the person does not see. */
  async booking(
    bookingId: string,
    { location, token }: DraftContext,
  ): Promise<BookingWithItems> {
    const booking = await this.bookings.findByIdInLocation(
      location.id,
      bookingId,
    );
    if (!(await this.access.canRead(token, booking)))
      throw new NotFoundException('Booking not found');
    return booking;
  }

  /** «Как в прошлый раз»: the last visit of the client here; null when it cannot be repeated. */
  async last(
    clientId: string,
    context: DraftContext,
  ): Promise<RepeatedVisit | null> {
    const { lastLocationVisit } = await this.history.clientSummary(
      context.location.id,
      clientId,
      context.now,
    );
    return (
      lastLocationVisit && this.repeated(lastLocationVisit.booking, context)
    );
  }

  /** Null for a bundle, a class, and a visit with a service that is not booked any more. */
  repeated(
    booking: BookingWithItems,
    { catalog, ownStaffId }: DraftContext,
  ): RepeatedVisit | null {
    const serviceIds = [
      ...new Set(booking.items.map((item) => item.serviceId)),
    ];
    const isPossible =
      !booking.bundleId &&
      !booking.groupSessionId &&
      serviceIds.length > 0 &&
      serviceIds.every((id) =>
        catalog.services.some((service) => service.id === id),
      );
    if (!isPossible) return null;
    const performers = performersOf(catalog, serviceIds);
    if (ownStaffId)
      return performers.some(({ id }) => id === ownStaffId)
        ? { booking, serviceIds, staffId: ownStaffId }
        : null;
    const staffIds = [...new Set(booking.items.map((item) => item.staffId))];
    const only = staffIds.length === 1 ? staffIds[0] : null;
    return {
      booking,
      serviceIds,
      staffId: performers.find(({ id }) => id === only)?.id ?? null,
    };
  }
}
