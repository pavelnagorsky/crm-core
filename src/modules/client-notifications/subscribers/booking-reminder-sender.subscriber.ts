import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { CLIENT_BOOKING_REMINDER_DUE_QUEUE } from '../constants/client-notification-events.constants.js';
import { BookingReminderDue } from '../events/client-notifications.events.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { BookingReminderMoment } from '../interfaces/booking-reminder-moment.interface.js';
import { isNight } from '../rules/sms-night.rules.js';
import { BookingReminderService } from '../services/booking-reminder.service.js';
import { NoticeChats } from '../services/notice-chats.service.js';
import { ReminderSmsService } from '../services/reminder-sms.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';
import { BookingMessageKind } from '../telegram/enums/booking-message-kind.enum.js';
import { bookingMessagePayload } from '../telegram/rules/booking-message-draft.js';

/** How long to wait before trying again while the SMS connection is not ready. */
const RETRY_MS = 15 * 60_000;

/**
 * Sends the reminders of a booking whose moment has come, by the bot of the salon or by SMS. Only the event of the row's current
 * `sendAt` acts; what to send follows the booking and the location's reminders now, each reminder
 * once (its key is in the SMS log or in the messages of the bot). Then the row moves to the next reminder or goes.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_BOOKING_REMINDER_DUE_QUEUE, { skipsHistory: true })
export class BookingReminderSender {
  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly reminders: BookingReminderService,
    private readonly bookings: SmsBookingReader,
    private readonly locations: SmsLocationService,
    private readonly sms: ReminderSmsService,
    private readonly chats: NoticeChats,
    private readonly bot: ClientBotMessages,
  ) {}

  @OnDomainEvent(BookingReminderDue)
  async onDue(
    event: DomainEventMessage<DomainEventData<typeof BookingReminderDue>>,
    now = new Date(),
  ): Promise<void> {
    const { bookingId, sendAt } = event.data;
    const messageIds = await this.db.$transaction(async (tx) => {
      if (
        !(await this.inbox.claim(tx, event, CLIENT_BOOKING_REMINDER_DUE_QUEUE))
      )
        return [];
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      const row = await this.reminders.find(bookingId, tx);
      if (!row || row.sendAt.toISOString() !== sendAt) return [];
      // The event may come a moment before the clock of this host reaches the time.
      const at = now < row.sendAt ? row.sendAt : now;
      const booking = await this.bookings.findForReminder(bookingId, tx);
      const due = booking
        ? await this.reminders.dueNow(booking, row.reminderKey, at, tx)
        : [];
      const sent =
        booking && due.length ? await this.send(tx, booking, due, at) : null;
      if (booking && sent?.isWaiting) {
        // The connection is not ready: try again until the visit starts.
        const retry = new Date(at.getTime() + RETRY_MS);
        if (retry < booking.startAt) {
          await this.reminders.retryAt(tx, booking, {
            sendAt: retry,
            reminderKey: row.reminderKey,
          });
          return sent.messageIds;
        }
      }
      await this.reminders.sync(
        tx,
        bookingId,
        at,
        new Set(due.map((reminder) => reminder.reminderKey)),
      );
      return sent?.messageIds ?? [];
    });
    for (const id of messageIds) await this.bot.deliver(id);
  }

  /**
   * The bot first: it is free. By SMS go those switched on for it, when the client is not in the bot; the rest have
   * nowhere to go. `isWaiting`: SMS are not connected right now.
   */
  private async send(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    due: BookingReminderMoment[],
    now: Date,
  ): Promise<{ messageIds: string[]; isWaiting: boolean }> {
    const chat = due.some(({ telegram }) => telegram)
      ? await this.chats.ofBooking(booking, tx)
      : null;
    const messageIds = chat
      ? await this.sendToBot(
          tx,
          booking,
          due.filter(({ telegram }) => telegram),
          chat.id,
          now,
        )
      : [];
    const bySms = due.filter(({ sms, telegram }) => sms && !(chat && telegram));
    const isWaiting =
      bySms.length > 0 &&
      Boolean(booking.clientPhone?.trim()) &&
      !(await this.sms.queue(tx, booking, bySms));
    return { messageIds, isWaiting };
  }

  private async sendToBot(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    due: BookingReminderMoment[],
    chatId: string,
    now: Date,
  ): Promise<string[]> {
    const { timezone } = await this.locations.profile(booking.locationId, tx);
    return this.bot.queueMany(
      due.map(({ reminderKey }) => ({
        chatId,
        kind: BookingMessageKind.REMINDER,
        bookingId: booking.id,
        payload: bookingMessagePayload(booking),
        reminderKey,
        dedupeKey: `${booking.id}:${reminderKey}`,
        silent: isNight(now, timezone),
        expiresAt: booking.startAt,
      })),
      tx,
      now,
    );
  }
}
