import { Injectable } from '@nestjs/common';
import { Booking } from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewWithStaff } from '../../reviews/interfaces/review-with-staff.interface.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { SubmitReviewDto } from '../../reviews/dto/submit-review.dto.js';
import { ClientBookingReviewContext } from '../interfaces/client-booking-review-context.interface.js';
import { CancelBookingDto } from '../dto/cancel-booking.dto.js';
import { ClientBookingSlotsRequestDto } from '../dto/client-booking-slots-request.dto.js';
import { RescheduleClientBookingDto } from '../dto/reschedule-client-booking.dto.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { PricedSlotsDay } from '../interfaces/priced-slots-day.interface.js';
import { assertClientCanManageBooking } from '../rules/booking-client.rules.js';
import { PublicSlotPricingService } from './public-slot-pricing.service.js';
import { BookingLifecycleService } from './write/booking-lifecycle.service.js';
import { BookingRescheduleService } from './write/booking-reschedule.service.js';

@Injectable()
export class BookingClientService {
  constructor(
    private readonly reschedule: BookingRescheduleService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly slotPricing: PublicSlotPricingService,
    private readonly reviews: ReviewsFacade,
    private readonly locations: LocationService,
  ) {}

  async getReviewContext(
    booking: BookingWithItems,
  ): Promise<ClientBookingReviewContext> {
    const settings = await this.locations.getBookingSettings(
      booking.locationId,
    );
    const state = await this.reviews.getBookingReviewState(
      booking,
      settings.reviewsEnabled,
    );
    const links = {
      google: settings.googleReviewUrl,
      yandex: settings.yandexReviewUrl,
    };
    return {
      ...state,
      // Sent with the form so the thank-you step needs no extra request; the UI shows them after the review.
      reviewLinks:
        (state.canReview || state.review) && (links.google || links.yandex)
          ? links
          : null,
    };
  }

  async submitReview(
    booking: BookingWithItems,
    dto: SubmitReviewDto,
  ): Promise<ReviewWithStaff> {
    const settings = await this.locations.getBookingSettings(
      booking.locationId,
    );
    const { review } = await this.reviews.submitForBooking(
      booking,
      dto,
      settings.reviewsEnabled,
    );
    return review;
  }

  /** Times the booking can move to, each with the price it would have there. */
  async availableSlots(
    booking: BookingWithItems,
    dto: ClientBookingSlotsRequestDto,
  ): Promise<PricedSlotsDay[]> {
    assertClientCanManageBooking(booking);
    return this.slotPricing.getRescheduleSlots(booking, dto.from, dto.to);
  }

  cancelByClient(
    booking: BookingWithItems,
    dto: CancelBookingDto,
  ): Promise<Booking> {
    return this.lifecycle.cancelByClient(booking, dto);
  }

  confirmByClient(booking: BookingWithItems): Promise<BookingWithItems> {
    return this.lifecycle.confirmByClient(booking);
  }

  async rescheduleByClient(
    booking: BookingWithItems,
    dto: RescheduleClientBookingDto,
  ): Promise<BookingWithItems> {
    const actor = {
      name: `${booking.clientFirstName} ${booking.clientLastName}`.trim(),
      role: AuditActorRole.CLIENT,
    };
    return this.reschedule.rescheduleByClient(
      booking,
      dto.startAt,
      dto.expectedTotal,
      actor,
    );
  }
}
