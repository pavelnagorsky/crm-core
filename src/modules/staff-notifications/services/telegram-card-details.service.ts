import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TelegramCard } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { timeText } from '../../../shared/time/date-text.js';
import { durationText } from '../../../shared/time/duration-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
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
    const notice = card.kind === (TelegramCardKind.NOTICE as string);
    const [location, viewer] = await Promise.all([
      card.locationId ? this.places.find(card) : null,
      notice ? this.access.viewer(card, userId) : null,
    ]);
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
        viewer && location && card.bookingId
          ? await this.booking(card.bookingId, viewer, location.timezone, now)
          : null,
    };
  }

  private async booking(
    bookingId: string,
    viewer: StaffNoticeViewer,
    timezone: string,
    now: Date,
  ): Promise<TelegramCardDetailsBooking | null> {
    const booking = await this.reader.cardBooking(bookingId);
    if (!booking || booking.deleted) return null;
    if (!this.access.seesBooking(viewer, booking)) return null;
    const actions = await this.access.actions(viewer, booking, now);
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
