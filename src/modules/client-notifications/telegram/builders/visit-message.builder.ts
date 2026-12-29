import { Injectable } from '@nestjs/common';
import { ClientBotMessage } from '@prisma/client';
import { ClientChangeWay } from '../../../bookings/enums/client-change-way.enum.js';
import { BookingReachService } from '../../../bookings/services/booking-reach.service.js';
import { ClientBotChatWithBot } from '../../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotScreenBuilder } from '../../../client-bot/interfaces/client-bot-screen-builder.interface.js';
import { ClientScreen } from '../../../client-bot/interfaces/client-screen.interface.js';
import { ClientBotRegistry } from '../../../client-bot/services/client-bot-registry.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { locationTerms } from '../../../location/terms/rules/location-terms.rules.js';
import { isStillTrue } from '../../rules/booking-message-fit.rules.js';
import { BookingReminderService } from '../../services/booking-reminder.service.js';
import { SmsBookingReader } from '../../services/sms-booking-reader.service.js';
import { VISIT_MESSAGE_RULES } from '../constants/visit-message-rules.constants.js';
import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';
import { BookingMessagePayload } from '../interfaces/booking-message-payload.interface.js';
import { VisitMessageKind } from '../interfaces/visit-message-kind.type.js';
import { mapUrl } from '../rules/map-url.js';
import { visitActions } from '../rules/visit-buttons.js';
import { currentMessageKind } from '../rules/visit-message-kind.js';
import { visitScreen } from '../rules/visit-screen.js';

/** The words of a message about a visit, made right before it goes from the booking as it is then. */
@Injectable()
export class VisitMessageBuilder implements ClientBotScreenBuilder {
  readonly kinds = Object.keys(VISIT_MESSAGE_RULES);
  readonly isNotice = true;

  constructor(
    private readonly bookings: SmsBookingReader,
    private readonly locations: LocationService,
    private readonly reminders: BookingReminderService,
    private readonly reach: BookingReachService,
    registry: ClientBotRegistry,
  ) {
    registry.addBuilder(this);
  }

  async build(
    message: ClientBotMessage,
    _chat: ClientBotChatWithBot,
    now: Date,
  ): Promise<ClientScreen | null> {
    const booking =
      message.bookingId &&
      (await this.bookings.findForNotice(message.bookingId));
    if (!booking) return null;
    const { startAt, previousStartAt } =
      message.payload as unknown as BookingMessagePayload;
    if (booking.startAt.toISOString() !== startAt) return null;
    const asked = message.kind as VisitMessageKind;
    const kind =
      message.telegramMessageId === null
        ? asked
        : currentMessageKind(asked, booking.status);
    if (!isStillTrue(booking, VISIT_MESSAGE_RULES[kind].statuses, now))
      return null;

    const location = await this.locations.getBookingSettings(
      booking.locationId,
    );
    const actions = visitActions(booking, location, now);
    return visitScreen(
      kind,
      {
        bookingId: booking.id,
        status: booking.status,
        startAt: booking.startAt,
        endAt: booking.endAt,
        timezone: location.timezone,
        terms: locationTerms(location),
        items: booking.items,
        byAbonement: booking.byAbonement,
        address: location.addressLine,
        phone:
          actions.changeWay === ClientChangeWay.ASK ? location.phone : null,
        ...actions,
        mapUrl: mapUrl(location),
        previousStartAt: previousStartAt ? new Date(previousStartAt) : null,
        remindsDayBefore:
          kind === BookingMessageKind.BOOKED &&
          (await this.reminders.remindsDayBefore(booking, now)),
        reason: booking.cancellationReason,
      },
      now,
    );
  }

  async delivered({ bookingId }: ClientBotMessage): Promise<void> {
    if (bookingId) await this.reach.markReached(bookingId);
  }
}
