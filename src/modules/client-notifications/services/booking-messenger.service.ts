import { Injectable } from '@nestjs/common';
import {
  BookingStatus,
  ClientBotChat,
  Prisma,
  SmsMessageKind,
} from '@prisma/client';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { smsEventSetting } from '../constants/sms-event-settings.constants.js';
import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';
import { BookingEventSmsKind } from '../interfaces/booking-event-sms-kind.type.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';
import { MessageBooking } from '../interfaces/message-booking.interface.js';
import { NoticeCause } from '../interfaces/notice-cause.interface.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { ToldNotice } from '../interfaces/told-notice.interface.js';
import { isStillTrue } from '../rules/booking-message-fit.rules.js';
import { isNight } from '../rules/sms-night.rules.js';
import { VISIT_MESSAGE_RULES } from '../telegram/constants/visit-message-rules.constants.js';
import { BookingMessageKind } from '../telegram/enums/booking-message-kind.enum.js';
import { VisitMessageKind } from '../telegram/interfaces/visit-message-kind.type.js';
import { bookingMessagePayload } from '../telegram/rules/booking-message-draft.js';
import { visitMessageKind } from '../telegram/rules/visit-message-kind.js';
import { BookingSmsService } from './booking-sms.service.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { NoticeChats } from './notice-chats.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsMessageService } from './sms-message.service.js';

/**
 * One channel for one event of a booking, chosen in the transaction of the event: the bot of the salon when the client
 * is there, else SMS. The email goes on its own.
 */
@Injectable()
export class BookingMessengerService {
  constructor(
    private readonly chats: NoticeChats,
    private readonly bot: ClientBotMessages,
    private readonly settings: ClientNotificationSettingsService,
    private readonly locations: SmsLocationService,
    private readonly sms: BookingSmsService,
    private readonly smsMessages: SmsMessageService,
  ) {}

  /** Under the lock of the booking. The caller delivers `messageId` after its transaction. */
  async queueEvent(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    kind: BookingEventSmsKind,
    cause: NoticeCause,
    now = new Date(),
  ): Promise<ToldNotice> {
    const known = cause.known ?? null;
    const target = await this.telegram(booking, kind, known, now, tx);
    if (!target) {
      const isQueued = await this.sms.queueEvent(tx, booking, kind);
      return {
        channel: isQueued ? ClientNoticeChannel.SMS : null,
        messageId: null,
      };
    }
    return this.toBot(tx, booking, target, cause, now);
  }

  /** A cancelled visit is back. Only the bot tells it: there is no such SMS, and no switch either. */
  async queueRestored(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    cause: NoticeCause,
    now = new Date(),
  ): Promise<ToldNotice> {
    const kind = BookingMessageKind.RESTORED;
    const chat =
      isStillTrue(booking, VISIT_MESSAGE_RULES[kind].statuses, now) &&
      (await this.chats.ofBooking(booking, tx));
    return chat
      ? this.toBot(tx, booking, { chat, kind }, cause, now)
      : { channel: null, messageId: null };
  }

  private async toBot(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    target: { chat: ClientBotChat; kind: VisitMessageKind },
    cause: NoticeCause,
    now: Date,
  ): Promise<ToldNotice> {
    // An SMS still waiting for the morning tells an older state.
    await this.smsMessages.deleteWaitingEvents(booking.id, tx);
    const { timezone } = await this.locations.profile(booking.locationId, tx);
    const messageId = await this.bot.queue(
      {
        chatId: target.chat.id,
        kind: target.kind,
        bookingId: booking.id,
        payload: bookingMessagePayload(booking, cause.known?.startAt),
        dedupeKey: `${cause.eventId}:${target.kind}:${booking.clientId ?? booking.id}`,
        silent: isNight(now, timezone),
        expiresAt: booking.startAt,
      },
      tx,
      now,
    );
    return { channel: ClientNoticeChannel.TELEGRAM, messageId };
  }

  /** The channel `queueEvent` would choose at `at`; null: the client hears of it by email at most. */
  async channel(
    booking: MessageBooking,
    kind: BookingEventSmsKind,
    known: KnownBooking | null,
    at: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<ClientNoticeChannel | null> {
    if (await this.telegram(booking, kind, known, at, tx))
      return ClientNoticeChannel.TELEGRAM;
    return (await this.sms.canQueue(booking, kind, at, tx))
      ? ClientNoticeChannel.SMS
      : null;
  }

  private async telegram(
    booking: MessageBooking,
    event: BookingEventSmsKind,
    known: KnownBooking | null,
    now: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<{ chat: ClientBotChat; kind: VisitMessageKind } | null> {
    const kind = visitMessageKind(event, booking.status, known?.status ?? null);
    if (!isStillTrue(booking, VISIT_MESSAGE_RULES[kind].statuses, now))
      return null;
    if (!(await this.isOn(booking.locationId, event, known, tx))) return null;
    const chat = await this.chats.ofBooking(booking, tx);
    return chat && { chat, kind };
  }

  /** The person waits for the answer to a request: it has no switch. */
  private async isOn(
    locationId: string,
    event: BookingEventSmsKind,
    known: KnownBooking | null,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const isAnswer =
      event === SmsMessageKind.REQUEST_CONFIRMED ||
      ((event === SmsMessageKind.STAFF_CANCELLED ||
        event === SmsMessageKind.SESSION_CANCELLED) &&
        known?.status === BookingStatus.PENDING);
    if (isAnswer) return true;
    const { telegram } = smsEventSetting(event);
    if (!telegram) return false;
    return (await this.settings.get(locationId, tx))[telegram];
  }
}
