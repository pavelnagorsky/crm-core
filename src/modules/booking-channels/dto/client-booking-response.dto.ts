import { ApiProperty, PickType } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ClientReviewDto } from '../../reviews/dto/client-review.dto.js';
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import {
  canClientManageBooking,
  clientAccessExpiresAt,
  clientChangesUntil,
} from '../../bookings/rules/booking-client.rules.js';
import { clientVisitEnd } from '../../bookings/rules/client-visit-time.rules.js';
import { CancelledBy } from '../../bookings/enums/cancelled-by.enum.js';
import { BookingResponseDto } from '../../bookings/dto/booking-response.dto.js';
import { ClientBookingItemResponseDto } from '../../bookings/dto/client-booking-item-response.dto.js';
import { ClientReviewLinksDto } from '../../bookings/dto/client-review-links.dto.js';
import { ClientBookingViewContext } from '../interfaces/client-booking-view-context.interface.js';
import { ClientBookingMailingsDto } from './client-booking-mailings.dto.js';
import { BookingFormThemeDto } from './booking-form-theme.dto.js';

export class ClientBookingResponseDto extends PickType(BookingResponseDto, [
  'id',
  'locationId',
  'startAt',
  'endAt',
  'partySize',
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

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The group session the booking has seats in (docs/group-sessions-api.md); the time and the staff member are in its only item. Moving it then asks public/bookings/me/group-sessions. Null for an ordinary visit',
  })
  groupSessionId: string | null;

  @ApiProperty({
    type: Boolean,
    description:
      'The waitlist booked the guest by itself when seats freed up: the page says that a seat was freed. False when staff booked the guest of the line and after a move to another session',
  })
  fromWaitlist: boolean;

  @ApiProperty({ type: Boolean })
  canCancel: boolean;

  @ApiProperty({ type: Boolean })
  canReschedule: boolean;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'Last moment the guest moves or cancels online (the location change deadline before the visit); null when the location turned guest changes off or the visit is not upcoming. Past it canCancel and canReschedule are false and the actions answer 409 BOOKING_CLIENT_CHANGE_DEADLINE_PASSED',
  })
  changesUntil: Date | null;

  @ApiProperty({
    enum: CancelledBy,
    enumName: 'CancelledBy',
    nullable: true,
    description: 'Who cancelled the booking; null while it is not cancelled',
  })
  cancelledBy: CancelledBy | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Path after /b/ of the location in the page the guest booked through while it is published and the location is in it, else the link of the location: its own earliest published page (`slug`), else its address in the published network page (`slug/bookingSlug`); null without one or when the location is closed for online booking. The "book again" button leads there',
  })
  bookingPagePath: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The page of the business «Мои записи» of the client is at: /b/{guestPageSlug}/my (docs/guest-page-api.md). The published network page, else the earliest page of a location, closed for booking or not; null without one',
  })
  guestPageSlug: string | null;

  @ApiProperty({
    type: () => BookingFormThemeDto,
    description:
      'Colors of the page or widget the guest booked through, else of the page above, else the default palette',
  })
  theme: BookingFormThemeDto;

  @ApiProperty({
    type: Boolean,
    description: 'The channel shows staff; false hides the staff card',
  })
  showStaff: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'The channel lets guests pick a resource (docs/resources-rental-tech.md, 8.5); false hides the resource card',
  })
  showResources: boolean;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'When the next SMS reminder goes out: SMS connected, the reminder on, the guest has a phone. Null when none will',
  })
  nextSmsReminderAt: Date | null;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'When the next reminder comes in the bot of the salon; nextSmsReminderAt is null then. Null when none will',
  })
  nextTelegramReminderAt: Date | null;

  @ApiProperty({
    type: Boolean,
    description:
      'A pending booking: the SMS that the salon confirmed it will go out (SMS connected, the event on, the guest has a phone)',
  })
  confirmationSms: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'A pending booking: the bot of the salon will say that the salon confirmed it; confirmationSms is false then',
  })
  confirmationTelegram: boolean;

  @ApiProperty({
    type: String,
    example: 'https://klendo.by/v/Ab3dE7k',
    description:
      'Short link of the booking, the same as in SMS. Its code also gives the calendar file: GET /public/booking-links/{code}/calendar.ics',
  })
  shortUrl: string;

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

  @ApiProperty({
    type: () => ClientBookingMailingsDto,
    nullable: true,
    description:
      'Mailings consent of the client; null when the booking has no client',
  })
  mailings: ClientBookingMailingsDto | null;

  static fromBooking(
    booking: BookingWithItems,
    context: ClientBookingViewContext,
  ): ClientBookingResponseDto {
    const { policy, review: reviewContext, now } = context;
    const canManage = canClientManageBooking(booking, policy, now);
    // The client sees the visit without the preparation after the last service.
    const endAt = clientVisitEnd(booking);
    return Object.assign(new ClientBookingResponseDto(), {
      id: booking.id,
      locationId: booking.locationId,
      startAt: booking.startAt,
      endAt,
      partySize: booking.partySize,
      groupSessionId: booking.groupSessionId,
      fromWaitlist:
        booking.fromWaitlist &&
        booking.createdByUserId === null &&
        context.inWaitlistSession,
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
        (endAt.getTime() - booking.startAt.getTime()) / 60_000,
      ),
      items: booking.items.map((item) =>
        ClientBookingItemResponseDto.fromBookingItem(item, context.heldVisits),
      ),
      canCancel: canManage,
      canReschedule: canManage,
      changesUntil: clientChangesUntil(booking, policy, now),
      cancelledBy: booking.cancelledBy,
      ...context.channel,
      guestPageSlug: context.guestPageSlug,
      nextSmsReminderAt: context.sms.nextReminderAt,
      nextTelegramReminderAt: context.sms.nextTelegramReminderAt,
      confirmationSms: context.sms.confirmationSms,
      confirmationTelegram: context.sms.confirmationTelegram,
      shortUrl: context.shortUrl,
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
      mailings: context.mailings,
    });
  }
}
