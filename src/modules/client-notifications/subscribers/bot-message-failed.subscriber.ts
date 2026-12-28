import { Injectable, Logger } from '@nestjs/common';
import { ClientBotMessage, Prisma, SmsMessageKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { BookingReachService } from '../../bookings/services/booking-reach.service.js';
import { ClientBotMessageFailed } from '../../client-bot/events/client-bot.events.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { CLIENT_BOT_FALLBACK_QUEUE } from '../constants/client-notification-events.constants.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { isStillTrue } from '../rules/booking-message-fit.rules.js';
import { eventSendAt } from '../rules/sms-night.rules.js';
import { BookingEmailService } from '../services/booking-email.service.js';
import { BookingReminderService } from '../services/booking-reminder.service.js';
import { BookingSmsService } from '../services/booking-sms.service.js';
import { ReminderSmsService } from '../services/reminder-sms.service.js';
import { SeriesNoticeReader } from '../services/series-notice-reader.service.js';
import { SeriesNoticeService } from '../services/series-notice.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';
import { VISIT_MESSAGE_RULES } from '../telegram/constants/visit-message-rules.constants.js';
import { BookingMessagePayload } from '../telegram/interfaces/booking-message-payload.interface.js';
import { VisitMessageRule } from '../telegram/interfaces/visit-message-rule.interface.js';

/**
 * Telegram did not take a message: the same news goes by SMS, by the usual rules of SMS (its switch, the night), if it
 * is still true. When SMS cannot carry it either, the booking says that the client was not reached.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_BOT_FALLBACK_QUEUE, { skipsHistory: true })
export class BotMessageFailedSubscriber {
  private readonly logger = new Logger(BotMessageFailedSubscriber.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly bot: ClientBotMessages,
    private readonly bookings: SmsBookingReader,
    private readonly locations: SmsLocationService,
    private readonly sms: BookingSmsService,
    private readonly reminders: BookingReminderService,
    private readonly reminderSms: ReminderSmsService,
    private readonly reader: SeriesNoticeReader,
    private readonly series: SeriesNoticeService,
    private readonly reach: BookingReachService,
    private readonly emails: BookingEmailService,
  ) {}

  @OnDomainEvent(ClientBotMessageFailed)
  async onFailed(
    event: DomainEventMessage<DomainEventData<typeof ClientBotMessageFailed>>,
    now = new Date(),
  ): Promise<void> {
    const { messageId } = event.data;
    await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, event, CLIENT_BOT_FALLBACK_QUEUE)))
        return;
      const message = await this.bot.find(messageId, tx);
      if (!message) return;
      const rule = (
        VISIT_MESSAGE_RULES as Partial<Record<string, VisitMessageRule>>
      )[message.kind];
      if (rule) await this.tellVisit(tx, message, rule, now);
      else await this.tellSeries(tx, message);
    });
  }

  private async tellVisit(
    tx: Prisma.TransactionClient,
    { id, bookingId, payload, reminderKey }: ClientBotMessage,
    { statuses, sms, isOwnStep }: VisitMessageRule,
    now: Date,
  ): Promise<void> {
    if (!bookingId || isOwnStep) return;
    await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
    const booking = await this.bookings.findForNotice(bookingId, tx);
    const { startAt } = payload as unknown as BookingMessagePayload;
    if (
      !booking ||
      booking.startAt.toISOString() !== startAt ||
      !isStillTrue(booking, statuses, now)
    )
      return;
    const isQueued =
      sms === SmsMessageKind.REMINDER
        ? await this.remind(tx, booking, reminderKey, now)
        : sms !== null && (await this.sms.queueEvent(tx, booking, sms));
    if (!isQueued) {
      await this.reach.markNotReached(bookingId, tx, now);
      // This email was held back in favour of the message.
      if (sms === SmsMessageKind.WAITLIST_ENROLLED)
        await this.emails.queueStatus(tx, booking, 'WAITLIST_ENROLLED');
    }
    this.logger.log(
      `client bot message goes another way: messageId=${id} bookingId=${bookingId} sms=${isQueued}`,
    );
  }

  /** By SMS only when this reminder is on for SMS: a free one never turns into a paid one. */
  private async remind(
    tx: Prisma.TransactionClient,
    booking: NoticeBooking,
    reminderKey: string | null,
    now: Date,
  ): Promise<boolean> {
    if (
      !reminderKey ||
      !booking.clientPhone?.trim() ||
      !(await this.reminders.goesBySms(booking, reminderKey, tx))
    )
      return false;
    const { timezone } = await this.locations.profile(booking.locationId, tx);
    const sendAt = eventSendAt(now, timezone);
    return (
      sendAt < booking.startAt &&
      this.reminderSms.queue(tx, booking, [{ sendAt, reminderKey }])
    );
  }

  private async tellSeries(
    tx: Prisma.TransactionClient,
    message: ClientBotMessage,
  ): Promise<void> {
    const notice = await this.reader.ofMessage(message, tx);
    if (!notice) return;
    const client = await this.reader.client(notice.clientId, tx);
    if (client) await this.series.queueSms(tx, notice, client);
  }
}
