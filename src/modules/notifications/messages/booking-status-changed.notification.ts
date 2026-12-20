import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { BookingNotificationData } from '../interfaces/booking-notification-data.interface.js';
import { BookingStatusChangeDetails } from '../interfaces/booking-status-change-details.interface.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';
import { EmailTemplate } from '../enums/email-template.enum.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';

/** The email variant: `RESCHEDULED_PENDING` - a guest move waits for the salon again. */
export type BookingStatusChangedStatus =
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'CANCELLED_BY_CLIENT'
  | 'RESCHEDULED'
  | 'RESCHEDULED_PENDING'
  /** Another person leads the group session, at the same time. */
  | 'STAFF_CHANGED'
  /** The group session was cancelled with everybody in it. */
  | 'SESSION_CANCELLED'
  /** A seat freed up: the system booked the guest from the waitlist. */
  | 'WAITLIST_ENROLLED';

export class BookingStatusChangedNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.CLIENT;
  readonly emailTemplate = EmailTemplate.BOOKING_STATUS_CHANGED;

  constructor(
    private readonly booking: BookingNotificationData,
    private readonly status: BookingStatusChangedStatus,
    private readonly details: BookingStatusChangeDetails = {},
  ) {
    super();
  }

  override reference(): EmailReference {
    return {
      locationId: this.booking.locationId,
      bookingId: this.booking.id,
      validUntil: this.booking.startAt,
    };
  }

  toEmail(): ChannelPayload {
    return {
      to: this.booking.clientEmail,
      data: {
        locationId: this.booking.locationId,
        clientFirstName: this.booking.clientFirstName,
        serviceTitle: this.booking.serviceTitle,
        performers: this.booking.performers,
        personNames: this.booking.personNames,
        startAt: this.booking.startAt,
        endAt: this.booking.endAt,
        timezone: this.booking.timezone,
        status: this.status,
        variant: this.status,
        struck:
          this.status === 'CANCELLED' || this.status === 'SESSION_CANCELLED',
        cancellationReason: this.details.cancellationReason ?? null,
        previousStartAt: this.details.previousStartAt ?? null,
        priceChange: this.details.priceChange ?? null,
        manageLink: this.details.manageLink ?? null,
        canChange: this.details.canChange ?? false,
      },
    };
  }
}
