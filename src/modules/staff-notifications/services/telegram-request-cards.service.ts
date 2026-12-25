import { HttpStatus, Injectable } from '@nestjs/common';
import { StaffNotificationKind } from '@prisma/client';
import { addHours } from 'date-fns';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { hasGlobalPermission } from '../../access/utils/has-global-permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingSearchOrderBy } from '../../bookings/enums/booking-search-order-by.enum.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardDraft } from '../../telegram/interfaces/telegram-card-draft.interface.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { brandClosed } from '../../telegram/utils/brand-closed.js';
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

/** «Заявки» of a day in the bot: a fresh card for every request the person may answer. */
@Injectable()
export class TelegramRequestCardsService {
  constructor(
    private readonly cards: TelegramCardsService,
    private readonly rows: StaffNotificationService,
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly billing: BillingFacade,
    private readonly locations: LocationService,
    private readonly reader: StaffNoticeReader,
  ) {}

  /** How many cards are on their way; 403 without the right to answer requests. */
  async send(
    locationId: string,
    day: string,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<number> {
    const staffId = await this.access.createStaffId(token, locationId);
    const { brandId } = await this.locations.findById(locationId);
    if (
      !hasGlobalPermission(token.permissions) &&
      (await this.billing.isBrandBlocked(brandId, now))
    )
      throw brandClosed(brandId);
    const link = (await this.cards.liveLinks([token.sub])).get(token.sub);
    if (!link)
      throw new AppException(
        ErrorCode.TELEGRAM_NOT_CONNECTED,
        HttpStatus.NOT_FOUND,
      );
    const { items } = await this.bookings.search(
      locationId,
      {
        status: BookingStatus.PENDING,
        startDateFrom: day,
        startDateTo: day,
        page: 1,
        pageSize: MAX_CARDS,
        orderBy: BookingSearchOrderBy.START_AT,
        orderDirection: OrderDirection.ASC,
      },
      staffId,
    );
    const requests = await this.reader.bookingList(
      items
        .filter((booking) => booking.startAt > now)
        .map((booking) => booking.id),
    );
    const drafts = requests.map((booking) =>
      requestDraft(booking, link.linkId, brandId, now),
    );
    return this.rows.transaction((tx) => this.cards.create(drafts, tx));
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
