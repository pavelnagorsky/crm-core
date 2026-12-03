import { ApiProperty, PickType } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ClientReviewDto } from '../../reviews/dto/client-review.dto.js';
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import {
  canClientConfirmBooking,
  canClientManageBooking,
  clientAccessExpiresAt,
} from '../rules/booking-client.rules.js';
import { ClientBookingReviewContext } from '../interfaces/client-booking-review-context.interface.js';
import { BookingResponseDto } from './booking-response.dto.js';
import { ClientBookingItemResponseDto } from './client-booking-item-response.dto.js';
import { ClientReviewLinksDto } from './client-review-links.dto.js';

const NO_REVIEW_CONTEXT: ClientBookingReviewContext = {
  canReview: false,
  review: null,
  reviewLinks: null,
};

export class ClientBookingResponseDto extends PickType(BookingResponseDto, [
  'id',
  'locationId',
  'startAt',
  'endAt',
  'executionMode',
  'status',
  'clientFirstName',
  'clientLastName',
  'clientPhone',
  'clientEmail',
  'notes',
  'certificateCode',
  'totalChargedPrice',
  'totalDuration',
] as const) {
  @ApiProperty({ type: () => ClientBookingItemResponseDto, isArray: true })
  items: ClientBookingItemResponseDto[];

  @ApiProperty({ type: Boolean })
  canCancel: boolean;

  @ApiProperty({ type: Boolean })
  canReschedule: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Pending visit that has not started: the client may confirm it (POST confirm)',
  })
  canConfirm: boolean;

  @ApiProperty({ type: Date })
  accessExpiresAt: Date;

  @ApiProperty({ type: String, nullable: true })
  cancellationReason: string | null;

  @ApiProperty({
    type: Boolean,
    description:
      'Completed visit, reviews enabled for the location; the review can be created or edited',
  })
  canReview: boolean;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'Last moment the review can be changed; null when canReview is false',
  })
  canReviewUntil: Date | null;

  @ApiProperty({ type: () => ClientReviewDto, nullable: true })
  review: ClientReviewDto | null;

  @ApiProperty({
    type: () => ClientReviewLinksDto,
    nullable: true,
    description:
      'Map review pages of the location, to show on the thank-you step after the review. Present while the review can be left or exists; null when the location has no links',
  })
  reviewLinks: ClientReviewLinksDto | null;

  static fromBooking(
    booking: BookingWithItems,
    reviewContext: ClientBookingReviewContext = NO_REVIEW_CONTEXT,
  ): ClientBookingResponseDto {
    const canManage = canClientManageBooking(booking);
    return Object.assign(new ClientBookingResponseDto(), {
      id: booking.id,
      locationId: booking.locationId,
      startAt: booking.startAt,
      endAt: booking.endAt,
      executionMode: booking.executionMode,
      status: booking.status,
      clientFirstName: booking.clientFirstName,
      clientLastName: booking.clientLastName,
      clientPhone: booking.clientPhone,
      clientEmail: booking.clientEmail,
      notes: booking.notes,
      certificateCode: booking.certificateCode
        ? formatCertificateCode(booking.certificateCode)
        : null,
      totalChargedPrice: MoneyUtils.format(
        booking.items.reduce(
          (sum, item) => sum.plus(item.customPrice ?? item.chargedPrice),
          new Prisma.Decimal(0),
        ),
      ),
      totalDuration: Math.round(
        (booking.endAt.getTime() - booking.startAt.getTime()) / 60_000,
      ),
      items: booking.items.map(ClientBookingItemResponseDto.fromBookingItem),
      canCancel: canManage,
      canReschedule: canManage,
      canConfirm: canClientConfirmBooking(booking),
      accessExpiresAt: clientAccessExpiresAt(booking),
      cancellationReason: booking.cancellationReason,
      canReview: reviewContext.canReview,
      canReviewUntil: reviewContext.canReview
        ? clientAccessExpiresAt(booking)
        : null,
      review: reviewContext.review
        ? ClientReviewDto.fromEntity(reviewContext.review)
        : null,
      reviewLinks: reviewContext.reviewLinks,
    });
  }
}
