import { ApiProperty } from '@nestjs/swagger';
import { BookingStatusStep } from '@prisma/client';
import { PendingNotice } from '../../client-notifications/interfaces/pending-notice.interface.js';
import { BookingSmsDto } from '../../client-notifications/dto/booking-sms.dto.js';
import { ReviewResponseDto } from '../../reviews/dto/review-response.dto.js';
import { ReviewWithStaff } from '../../reviews/interfaces/review-with-staff.interface.js';
import { BookingReviewRequest } from '../interfaces/booking-review-request.interface.js';
import { BookingTrafficDetails } from '../interfaces/booking-traffic-details.interface.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { VisitPaymentSummary } from '../interfaces/visit-payment-summary.interface.js';
import { BookingCancellationDto } from './booking-cancellation.dto.js';
import { BookingPaymentDto } from './booking-payment.dto.js';
import { BookingResponseDto } from './booking-response.dto.js';
import { BookingReviewRequestDto } from './booking-review-request.dto.js';
import { BookingStatusStepDto } from './booking-status-step.dto.js';
import { BookingTrafficTouchResponseDto } from './booking-traffic-touch-response.dto.js';

/** Booking card in the staff panel: the booking, its payment and the client's review. */
export class BookingDetailsResponseDto extends BookingResponseDto {
  @ApiProperty({
    type: () => ReviewResponseDto,
    nullable: true,
    description:
      'Review of this visit, hidden ones included. Null when there is none or the user lacks review:read',
  })
  review: ReviewResponseDto | null;

  @ApiProperty({
    type: () => BookingTrafficTouchResponseDto,
    nullable: true,
    description:
      'The touch recorded with an online booking (UTM, referrer host, click id type). Null for a direct visit and for manual bookings',
  })
  traffic: BookingTrafficTouchResponseDto | null;

  @ApiProperty({
    type: Boolean,
    description:
      "This is the client's first booking in the brand: the one that brought the client",
  })
  isClientAcquisition: boolean;

  @ApiProperty({
    type: () => BookingPaymentDto,
    description:
      'Payment of the visit. The authoritative amount due of a visit: services by the booking plus sold products.',
  })
  payment: BookingPaymentDto;

  @ApiProperty({
    type: () => BookingSmsDto,
    isArray: true,
    description:
      'The latest SMS to the client about this booking, newest first, up to 5',
  })
  sms: BookingSmsDto[];

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'The last message about the visit reached the client nowhere, neither in the bot of the salon nor by SMS; null once a later one gets through',
  })
  clientNotReachedAt: Date | null;

  @ApiProperty({
    type: () => BookingReviewRequestDto,
    nullable: true,
    description:
      'Asking the client for a review. Null when reviews are off in the location, the booking is not COMPLETED or is deleted, a review already exists, or the client link expired',
  })
  reviewRequest: BookingReviewRequestDto | null;

  @ApiProperty({
    type: () => BookingStatusStepDto,
    isArray: true,
    description:
      'The status path of the visit, oldest first: created, confirmed, completed, cancelled and so on',
  })
  statusSteps: BookingStatusStepDto[];

  @ApiProperty({
    type: () => BookingCancellationDto,
    nullable: true,
    description: 'The cancellation of a cancelled visit; null otherwise',
  })
  cancellation: BookingCancellationDto | null;

  static fromBooking(
    booking: BookingWithItems,
    review: ReviewWithStaff | null,
    traffic: BookingTrafficDetails,
    payment: VisitPaymentSummary,
    sms: BookingSmsDto[],
    reviewRequest: BookingReviewRequest | null,
    clientNotice: PendingNotice | null,
    statusSteps: readonly BookingStatusStep[],
  ): BookingDetailsResponseDto {
    return Object.assign(new BookingDetailsResponseDto(), {
      ...BookingResponseDto.fromEntity(booking, clientNotice),
      review: review ? ReviewResponseDto.fromEntity(review) : null,
      traffic: traffic.touch
        ? BookingTrafficTouchResponseDto.fromEntity(traffic.touch)
        : null,
      isClientAcquisition: traffic.isClientAcquisition,
      payment: BookingPaymentDto.fromSummary(payment),
      sms,
      clientNotReachedAt: booking.clientNotReachedAt,
      reviewRequest: reviewRequest
        ? BookingReviewRequestDto.fromState(reviewRequest)
        : null,
      statusSteps: statusSteps.map((step) =>
        BookingStatusStepDto.fromEntity(step),
      ),
      cancellation: BookingCancellationDto.fromBooking(booking, statusSteps),
    });
  }
}
