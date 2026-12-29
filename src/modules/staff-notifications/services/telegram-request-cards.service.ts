import { ForbiddenException, Injectable } from '@nestjs/common';
import { StaffNotificationKind } from '@prisma/client';
import { addHours } from 'date-fns';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingRequestPlace } from '../../bookings/interfaces/booking-request-place.interface.js';
import { BookingSearchOrderBy } from '../../bookings/enums/booking-search-order-by.enum.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardDraft } from '../../telegram/interfaces/telegram-card-draft.interface.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNoticeCardPayload } from '../interfaces/staff-notice-card-payload.interface.js';
import {
  bookingData,
  bookingLink,
} from '../rules/staff-notification-data.rules.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';
import { StaffNotificationService } from './staff-notification.service.js';

/** More requests in one day than a person answers one by one in a chat. */
const MAX_CARDS = 50;
/** The person waits for them now. */
const LIFETIME_HOURS = 1;

/** «Ответить на заявки» in the bot: a fresh card for every request the person may answer. */
@Injectable()
export class TelegramRequestCardsService {
  constructor(
    private readonly cards: TelegramCardsService,
    private readonly rows: StaffNotificationService,
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly chat: TelegramChatAccess,
    private readonly locations: LocationService,
    private readonly reader: StaffNoticeReader,
  ) {}

  /** How many cards are on their way; `day` null - of all days ahead; 403 without the right to answer requests. */
  async send(
    locationId: string,
    day: string | null,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<number> {
    const ids = await this.waiting(locationId, day, token, now);
    const { brandId } = await this.locations.findById(locationId);
    const linkId = await this.chat.linkId(token, brandId, now);
    const requests = await this.reader.bookingList(ids);
    const drafts = requests.map((booking) =>
      requestDraft(booking, linkId, brandId, now),
    );
    return this.rows.transaction((tx) => this.cards.create(drafts, tx));
  }

  /** How many `send` would send for all days ahead, by location; one where it would refuse is absent. */
  async count(
    locationIds: string[],
    token: TokenPayloadDto,
    now: Date,
  ): Promise<Map<string, number>> {
    const places = await Promise.all(
      locationIds.map((locationId) => this.place(locationId, token)),
    );
    const counts = await this.reader.countRequests(
      places.filter((place) => place !== null),
      now,
    );
    return new Map(
      [...counts].map(([id, count]) => [id, Math.min(count, MAX_CARDS)]),
    );
  }

  /** Null: the right to own bookings without a profile of a working master. */
  private async place(
    locationId: string,
    token: TokenPayloadDto,
  ): Promise<BookingRequestPlace | null> {
    try {
      const staffId = await this.access.createStaffId(token, locationId);
      return { locationId, staffId };
    } catch (error) {
      if (error instanceof ForbiddenException) return null;
      throw error;
    }
  }

  /** Bookings that wait for an answer the person may give, the earliest first. */
  private async waiting(
    locationId: string,
    day: string | null,
    token: TokenPayloadDto,
    now: Date,
  ): Promise<string[]> {
    const staffId = await this.access.createStaffId(token, locationId);
    const { items } = await this.bookings.search(
      locationId,
      {
        status: BookingStatus.PENDING,
        ...(day
          ? { startDateFrom: day, startDateTo: day }
          : { startFrom: now.toISOString() }),
        page: 1,
        pageSize: MAX_CARDS,
        orderBy: BookingSearchOrderBy.START_AT,
        orderDirection: OrderDirection.ASC,
      },
      staffId,
    );
    return items
      .filter((booking) => booking.startAt > now)
      .map((booking) => booking.id);
  }
}

function requestDraft(
  booking: StaffNoticeBooking,
  linkId: string,
  brandId: string,
  now: Date,
): TelegramCardDraft {
  const payload: StaffNoticeCardPayload = {
    notificationId: null,
    onRequest: true,
    coalesce: false,
    byClient: true,
    data: bookingData(StaffNotificationKind.BOOKING_REQUESTED, booking),
    link: bookingLink(booking.locationId, booking.id),
    reviewId: null,
  };
  return {
    linkId,
    kind: TelegramCardKind.NOTICE,
    dedupeKey: null,
    brandId,
    locationId: booking.locationId,
    bookingId: booking.id,
    sourceId: null,
    payload: payload as unknown as TelegramCardDraft['payload'],
    silent: false,
    sendAt: now,
    expiresAt: addHours(now, LIFETIME_HOURS),
  };
}
