import { Injectable } from '@nestjs/common';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewWithStaff } from '../../reviews/interfaces/review-with-staff.interface.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { SubmitReviewDto } from '../../reviews/dto/submit-review.dto.js';
import { CancelBookingDto } from '../dto/cancel-booking.dto.js';
import { ClientBookingSlotsRequestDto } from '../dto/client-booking-slots-request.dto.js';
import { RescheduleClientBookingDto } from '../dto/reschedule-client-booking.dto.js';
import { ClientActionOptions } from '../interfaces/client-action-options.interface.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { PricedSlotsDay } from '../interfaces/priced-slots-day.interface.js';
import { PublicGroupSessionsDay } from '../interfaces/public-group-sessions-day.interface.js';
import { assertClientCanManageBooking } from '../rules/booking-client.rules.js';
import { assertNotInSession } from '../rules/group-participant.rules.js';
import { PublicSlotPricingService } from './public-slot-pricing.service.js';
import { BookingLifecycleService } from './write/booking-lifecycle.service.js';
import { PublicGroupSessionsService } from './read/public-group-sessions.service.js';
import { BookingRescheduleService } from './write/booking-reschedule.service.js';
import { GroupParticipantService } from './write/group-participant.service.js';

@Injectable()
export class BookingClientService {
  constructor(
    private readonly reschedule: BookingRescheduleService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly slotPricing: PublicSlotPricingService,
    private readonly reviews: ReviewsFacade,
    private readonly locations: LocationService,
    private readonly groupSessions: PublicGroupSessionsService,
    private readonly participants: GroupParticipantService,
  ) {}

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
    assertClientCanManageBooking(
      booking,
      await this.locations.getBookingSettings(booking.locationId),
    );
    assertNotInSession(booking);
    return this.slotPricing.getRescheduleSlots(booking, dto.from, dto.to);
  }

  /** Sessions the seats can move to, each with the price the booking would have there. */
  availableSessions(
    booking: BookingWithItems,
    dto: ClientBookingSlotsRequestDto,
  ): Promise<PublicGroupSessionsDay[]> {
    return this.groupSessions.listForMove(booking, dto);
  }

  cancelByClient(
    booking: BookingWithItems,
    dto: CancelBookingDto,
  ): Promise<BookingWithItems> {
    return this.lifecycle.cancelByClient(booking, dto);
  }

  async rescheduleByClient(
    booking: BookingWithItems,
    dto: RescheduleClientBookingDto,
    options: ClientActionOptions = {},
  ): Promise<BookingWithItems> {
    const actor = {
      name: `${booking.clientFirstName} ${booking.clientLastName}`.trim(),
      role: AuditActorRole.CLIENT,
    };
    if (dto.groupSessionId)
      return this.participants.moveToSession(
        booking,
        {
          groupSessionId: dto.groupSessionId,
          allowOverbook: false,
          expectedTotal: dto.expectedTotal,
          ...options,
        },
        actor,
      );
    assertNotInSession(booking);
    return this.reschedule.rescheduleByClient(
      booking,
      // Validated: required without a session.
      dto.startAt!,
      dto.expectedTotal,
      actor,
      options,
    );
  }
}
