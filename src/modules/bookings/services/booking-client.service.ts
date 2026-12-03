import { Injectable, Logger } from '@nestjs/common';
import { Booking } from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewWithStaff } from '../../reviews/interfaces/review-with-staff.interface.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { SubmitReviewDto } from '../../reviews/dto/submit-review.dto.js';
import { StaffBookingAction } from '../../staff-notifications/enums/staff-booking-action.enum.js';
import { ClientBookingReviewContext } from '../interfaces/client-booking-review-context.interface.js';
import { CancelBookingDto } from '../dto/cancel-booking.dto.js';
import { ClientBookingSlotsRequestDto } from '../dto/client-booking-slots-request.dto.js';
import { RescheduleClientBookingDto } from '../dto/reschedule-client-booking.dto.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { PricedSlotsDay } from '../interfaces/priced-slots-day.interface.js';
import { assertClientCanManageBooking } from '../rules/booking-client.rules.js';
import { servicesTotal } from '../rules/booking-services-total.rules.js';
import { BookingEventsService } from './booking-events.service.js';
import { PublicSlotPricingService } from './public-slot-pricing.service.js';
import { BookingLifecycleService } from './write/booking-lifecycle.service.js';
import { BookingRescheduleService } from './write/booking-reschedule.service.js';

@Injectable()
export class BookingClientService {
  private readonly logger = new Logger(BookingClientService.name);

  constructor(
    private readonly reschedule: BookingRescheduleService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly slotPricing: PublicSlotPricingService,
    private readonly events: BookingEventsService,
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
    const { review, created } = await this.reviews.submitForBooking(
      booking,
      dto,
      settings.reviewsEnabled,
    );
    if (created) this.events.notifyStaffOfReview(review.id);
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
    const updated = await this.reschedule.rescheduleByClient(
      booking,
      dto.startAt,
      dto.expectedTotal,
      actor,
    );
    if (updated.startAt.getTime() === booking.startAt.getTime()) return updated;
    await this.events.updated(booking, updated, actor);
    try {
      await this.events.notifyStatus(updated, 'RESCHEDULED', {
        previousStartAt: booking.startAt,
        previousServicesTotal: servicesTotal(booking.items),
      });
    } catch (error) {
      this.logger.error(
        `Failed to notify client about rescheduled booking ${booking.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
    this.events.notifyStaffOfClient(
      updated.id,
      StaffBookingAction.RESCHEDULED,
      booking.startAt,
    );
    return updated;
  }
}
