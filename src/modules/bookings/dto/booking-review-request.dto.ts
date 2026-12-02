import { ApiProperty } from '@nestjs/swagger';
import { BookingReviewRequest } from '../interfaces/booking-review-request.interface.js';
import { BookingReviewRequestEmailDto } from './booking-review-request-email.dto.js';
import { BookingReviewRequestSmsDto } from './booking-review-request-sms.dto.js';

/** The «Отзыв клиента» block of a completed visit without a review: what was sent and until when the link works. */
export class BookingReviewRequestDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'The client link and the review form work until then: 14 days after the end of the visit',
  })
  linkExpiresAt: string;

  @ApiProperty({
    type: () => BookingReviewRequestEmailDto,
    nullable: true,
    description: 'The newest review request email; null when none was queued',
  })
  email: BookingReviewRequestEmailDto | null;

  @ApiProperty({
    type: () => BookingReviewRequestSmsDto,
    nullable: true,
    description: 'The newest review request SMS; null when none was queued',
  })
  sms: BookingReviewRequestSmsDto | null;

  static fromState(
    this: void,
    state: BookingReviewRequest,
  ): BookingReviewRequestDto {
    return {
      linkExpiresAt: state.linkExpiresAt.toISOString(),
      email: state.email
        ? BookingReviewRequestEmailDto.fromEntity(state.email)
        : null,
      sms: state.sms ? BookingReviewRequestSmsDto.fromEntity(state.sms) : null,
    };
  }
}
