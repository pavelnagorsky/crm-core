import { Injectable } from '@nestjs/common';
import {
  BookingClientLate,
  BookingLateAnswered,
} from '../../booking-lateness/events/booking-lateness.events.js';
import {
  BOOKING_STATE_EVENTS,
  BookingPaid,
} from '../../bookings/events/booking.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { STAFF_BOOKING_CARDS_QUEUE } from '../constants/staff-notification-queue.constants.js';
import { StaffNoticeReader } from '../services/staff-notice-reader.service.js';
import { StaffNotificationService } from '../services/staff-notification.service.js';

/**
 * Cards of a booking and of its client show it as it is now, and what the person who changed it was told about it is read, whether they
 * pressed in Telegram or in the cabinet. Each event only asks to draw the cards again from the database, so a repeated
 * or reordered one changes nothing.
 */
@Injectable()
@DomainEventSubscriber(STAFF_BOOKING_CARDS_QUEUE, { skipsHistory: true })
export class BookingCardsSubscriber {
  constructor(
    private readonly rows: StaffNotificationService,
    private readonly cards: TelegramCardsService,
    private readonly reader: StaffNoticeReader,
  ) {}

  // A payment changes the version, and the buttons of a card send the one it shows.
  @OnDomainEvent(
    ...BOOKING_STATE_EVENTS,
    BookingPaid,
    BookingClientLate,
    BookingLateAnswered,
  )
  async onBookingChanged(
    event: DomainEventMessage<{ bookingId: string }>,
  ): Promise<void> {
    const { bookingId } = event.data;
    const actorUserId = event.actor.id;
    const clientId = await this.reader.clientIdOf(bookingId);
    await this.rows.transaction(async (tx) => {
      if (actorUserId)
        await this.rows.markBookingRead(
          actorUserId,
          bookingId,
          new Date(event.occurredAt),
          tx,
        );
      await this.cards.refreshBooking(bookingId, tx);
      if (clientId)
        await this.cards.refreshSource(TelegramCardKind.CLIENT, clientId, tx);
    });
  }
}
