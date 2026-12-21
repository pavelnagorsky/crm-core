import { Injectable } from '@nestjs/common';
import { Prisma, SmsConnectionStatus, SmsMessageKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { CLIENT_BOOKING_REMINDER_DUE_QUEUE } from '../constants/client-notification-events.constants.js';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { BookingReminderDue } from '../events/client-notifications.events.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { SmsReminderDue } from '../interfaces/sms-reminder-due.interface.js';
import { composeBookingSms } from '../rules/sms-compose.rules.js';
import { usesLink } from '../rules/sms-link.rules.js';
import { BookingReminderService } from '../services/booking-reminder.service.js';
import { BookingShortLinkService } from '../services/booking-short-link.service.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';
import { SmsOutboxService } from '../services/sms-outbox.service.js';

/** How long to wait before trying again while the SMS connection is not ready. */
const RETRY_MS = 15 * 60_000;

/**
 * Sends the SMS reminders of a booking whose moment has come. Only the event of the row's current
 * `sendAt` acts; what to send follows the booking and the location's reminders now, each reminder
 * once (its key is in the SMS log). Then the row moves to the next reminder or goes.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_BOOKING_REMINDER_DUE_QUEUE)
export class BookingReminderSender {
  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly reminders: BookingReminderService,
    private readonly bookings: SmsBookingReader,
    private readonly settings: ClientNotificationSettingsService,
    private readonly connections: SmsConnectionFacade,
    private readonly locations: SmsLocationService,
    private readonly outbox: SmsOutboxService,
    private readonly shortLinks: BookingShortLinkService,
  ) {}

  @OnDomainEvent(BookingReminderDue)
  async onDue(
    event: DomainEventMessage<DomainEventData<typeof BookingReminderDue>>,
    now = new Date(),
  ): Promise<void> {
    const { bookingId, sendAt } = event.data;
    await this.db.$transaction(async (tx) => {
      if (
        !(await this.inbox.claim(tx, event, CLIENT_BOOKING_REMINDER_DUE_QUEUE))
      )
        return;
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      const row = await this.reminders.find(bookingId, tx);
      if (!row || row.sendAt.toISOString() !== sendAt) return;
      // The event may come a moment before the clock of this host reaches the time.
      const at = now < row.sendAt ? row.sendAt : now;
      const booking = await this.bookings.findForReminder(bookingId, tx);
      const due = booking ? await this.reminders.dueNow(booking, at, tx) : [];
      if (booking && due.length && !(await this.send(tx, booking, due))) {
        // The connection is not ready: try again until the visit starts.
        const retry = new Date(at.getTime() + RETRY_MS);
        if (retry < booking.startAt) {
          await this.reminders.retryAt(tx, booking, retry);
          return;
        }
      }
      await this.reminders.sync(
        tx,
        bookingId,
        at,
        new Set(due.map((reminder) => reminder.reminderKey)),
      );
    });
  }

  /** False when nothing went because the connection is not ready. */
  private async send(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    due: SmsReminderDue[],
  ): Promise<boolean> {
    const connection = await this.connections.active(booking.locationId, tx);
    if (
      !connection ||
      connection.status !== SmsConnectionStatus.ACTIVE ||
      !connection.sender
    )
      return false;
    const [profile, settings] = await Promise.all([
      this.locations.profile(booking.locationId, tx),
      this.settings.get(booking.locationId, tx),
    ]);
    const template =
      settings.textReminder ?? SMS_DEFAULT_TEXTS[SmsMessageKind.REMINDER];
    const link = usesLink(template)
      ? await this.shortLinks.url(booking.id, tx)
      : '';
    for (const reminder of due)
      await this.outbox.enqueue(
        composeBookingSms({
          booking,
          kind: SmsMessageKind.REMINDER,
          template,
          link,
          profile,
          provider: connection.provider,
          sender: connection.sender,
          sendAt: reminder.sendAt,
          reminderKey: reminder.reminderKey,
        }),
        tx,
      );
    return true;
  }
}
