import { Injectable, NotFoundException } from '@nestjs/common';
import { addHours } from 'date-fns';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import { OpenBookingCardDto } from '../dto/open-booking-card.dto.js';
import { OpenedBookingPayload } from '../interfaces/opened-booking-payload.interface.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';

/** The person waits for it now. */
const LIFETIME_HOURS = 1;

/** «Открыть запись» of the bot, wherever the button is. */
@Injectable()
export class OpenedBookingCards {
  constructor(
    private readonly cards: TelegramCardsService,
    private readonly chat: TelegramChatAccess,
    private readonly access: BookingAccessService,
    private readonly locations: LocationService,
    private readonly reader: StaffNoticeReader,
  ) {}

  /** Returns the location of the booking. 404 for a booking that is deleted or that the person does not see. */
  async open(
    { bookingId, messageId, clientId, staffId }: OpenBookingCardDto,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<string> {
    const booking = await this.reader.cardBooking(bookingId);
    if (
      !booking ||
      booking.deleted ||
      !(await this.access.canRead(token, booking))
    )
      throw new NotFoundException('Booking not found');
    const { brandId } = await this.locations.findById(booking.locationId);
    const payload: OpenedBookingPayload = {
      clientId: clientId ?? null,
      staffId: staffId ?? null,
    };
    await this.cards.open(
      {
        linkId: await this.chat.linkId(token, brandId, now),
        kind: TelegramCardKind.BOOKING,
        dedupeKey: null,
        brandId,
        locationId: booking.locationId,
        bookingId,
        sourceId: null,
        payload: { ...payload },
        silent: true,
        sendAt: now,
        expiresAt: addHours(now, LIFETIME_HOURS),
      },
      messageId ?? null,
    );
    return booking.locationId;
  }
}
