import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BookingStatus, TelegramCard } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { timeText } from '../../../shared/time/date-text.js';
import { durationText } from '../../../shared/time/duration-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { OpenedBookingPayload } from '../interfaces/opened-booking-payload.interface.js';
import { TelegramCardAction } from '../interfaces/staff-booking-card-action.type.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { StaffNoticeCardPayload } from '../interfaces/staff-notice-card-payload.interface.js';
import { StaffNoticeViewer } from '../interfaces/staff-notice-viewer.interface.js';
import { TelegramCardDetailsBooking } from '../interfaces/telegram-card-details-booking.interface.js';
import { TelegramCardDetails } from '../interfaces/telegram-card-details.interface.js';
import { onlyPerformer } from '../rules/staff-booking-card.rules.js';
import { visitFields } from '../rules/staff-notification-data.rules.js';
import {
  staffNotificationPath,
  staffNotificationUrl,
} from '../rules/staff-notification-path.rules.js';
import { OpenedBookingAccess } from './opened-booking-access.service.js';
import { StaffNoticeCardAccess } from './staff-notice-card-access.service.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';
import { StaffNotificationPlaceService } from './staff-notification-place.service.js';

const NO_NAME = 'Без имени';

/** A card of the bot as its buttons need it: the current booking and what the person may do with it. */
@Injectable()
export class TelegramCardDetailsService {
  private readonly frontendDomain: string;

  constructor(
    private readonly cards: TelegramCardsService,
    private readonly access: StaffNoticeCardAccess,
    private readonly openedAccess: OpenedBookingAccess,
    private readonly bookings: BookingsFacade,
    private readonly reader: StaffNoticeReader,
    private readonly places: StaffNotificationPlaceService,
    config: ConfigService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  /** 404 for a card of someone else or an old one. */
  async find(
    cardId: string,
    userId: string,
    now = new Date(),
  ): Promise<TelegramCardDetails> {
    const card = await this.cards.findOwn(cardId, userId);
    if (!card) throw new NotFoundException('Card not found');
    return this.detailsOf(card, userId, now);
  }

  /** The card on the last screen of the person, for «отмена» said without a card. */
  async opened(
    userId: string,
    now = new Date(),
  ): Promise<TelegramCardDetails | null> {
    const card = await this.cards.opened(userId, now);
    return card && this.detailsOf(card, userId, now);
  }

  private async detailsOf(
    card: TelegramCard,
    userId: string,
    now: Date,
  ): Promise<TelegramCardDetails> {
    const [location, booking, viewer] = await Promise.all([
      card.locationId ? this.places.find(card) : null,
      card.bookingId ? this.reader.cardBooking(card.bookingId) : null,
      card.kind === (TelegramCardKind.NOTICE as string)
        ? this.access.viewer(card, userId)
        : null,
    ]);
    const actions =
      booking && !booking.deleted
        ? await this.actions(card, booking, viewer, userId, now)
        : null;
    return {
      id: card.id,
      brandId: card.brandId,
      location: location && {
        id: location.id,
        name: location.name,
        timezone: location.timezone,
        today: TimeUtils.zonedDateStr(now, location.timezone),
      },
      url: viewer && this.url(card),
      booking:
        booking && actions && location
          ? await this.booking(booking, actions, location.timezone)
          : null,
      fromStaffId:
        card.kind === (TelegramCardKind.BOOKING as string)
          ? ((card.payload as unknown as OpenedBookingPayload).staffId ?? null)
          : null,
    };
  }

  /** What the card of the kind lets the person do; null: they do not see the booking any more. */
  private async actions(
    card: TelegramCard,
    booking: StaffNoticeCardBooking,
    viewer: StaffNoticeViewer | null,
    userId: string,
    now: Date,
  ): Promise<TelegramCardAction[] | null> {
    if (card.kind === (TelegramCardKind.BOOKING as string)) {
      const reader = await this.openedAccess.reader(userId, booking);
      return reader && this.openedAccess.actions(reader, booking, now);
    }
    return viewer && this.access.seesBooking(viewer, booking)
      ? this.access.actions(
          viewer,
          booking,
          (card.payload as unknown as StaffNoticeCardPayload).data,
          now,
        )
      : null;
  }

  private async booking(
    booking: StaffNoticeCardBooking,
    actions: TelegramCardAction[],
    timezone: string,
  ): Promise<TelegramCardDetailsBooking> {
    const performer = onlyPerformer(booking.items);
    const staff = performer && {
      id: performer.staffId,
      name: performer.staffName,
      kind: performer.staffKind,
    };
    return {
      id: booking.id,
      version: booking.version,
      client: visitFields(booking).clientName ?? NO_NAME,
      service: serviceLine(booking),
      day: TimeUtils.zonedDateStr(booking.startAt, timezone),
      time: timeText(booking.startAt, timezone),
      endTime: timeText(booking.endAt, timezone),
      staff,
      moveTo:
        staff && actions.includes('move') ? await this.moveTo(booking) : [],
      completed: booking.status === BookingStatus.COMPLETED,
      actions,
    };
  }

  /** Exactly who the move accepts: the current one is left out when they stopped doing the service. */
  private async moveTo({
    id,
    locationId,
  }: StaffNoticeCardBooking): Promise<TelegramCardDetailsBooking['moveTo']> {
    return this.bookings.moveTargets(
      await this.bookings.findByIdInLocation(locationId, id),
    );
  }

  private url(card: TelegramCard): string {
    const { link, notificationId } =
      card.payload as unknown as StaffNoticeCardPayload;
    return staffNotificationUrl(
      staffNotificationPath(link, card.brandId),
      notificationId,
      this.frontendDomain,
    );
  }
}

/** «Маникюр с покрытием, 1 ч 30 мин»; the text of an hourly service names its length itself. */
function serviceLine(booking: StaffNoticeCardBooking): string {
  const title = visitFields(booking).serviceTitle ?? '';
  if (booking.items.some((item) => item.hourly)) return title;
  const minutes = Math.round(
    (booking.endAt.getTime() - booking.startAt.getTime()) / 60_000,
  );
  return [title, durationText(minutes)].filter(Boolean).join(', ');
}
