import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BookingStatus, TelegramCard } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingHistoryReadService } from '../../bookings/services/read/booking-history-read.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramBookingScreen } from '../../telegram/interfaces/telegram-booking-screen.interface.js';
import { TelegramCardBuilder } from '../../telegram/interfaces/telegram-card-builder.interface.js';
import { TelegramScreen } from '../../telegram/interfaces/telegram-screen.type.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { OpenedBookingPayload } from '../interfaces/opened-booking-payload.interface.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import {
  clientVisitsText,
  noShowsText,
} from '../rules/client-visits-text.rules.js';
import { bookingLink } from '../rules/staff-notification-data.rules.js';
import {
  staffNotificationPath,
  staffNotificationUrl,
} from '../rules/staff-notification-path.rules.js';
import {
  bookingTitle,
  openedBookingText,
} from '../texts/opened-booking.text.js';
import { cardText } from '../texts/staff-text.format.js';
import { OpenedBookingAccess } from './opened-booking-access.service.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';
import { StaffNotificationPlaceService } from './staff-notification-place.service.js';
import { StaffNotificationTextService } from './staff-notification-text.service.js';

type Context = StaffNotificationTextContext;

/**
 * A booking the person opened: from the schedule, a client card or a notification. One already in the chat always gets
 * a view, without the client's name, number and notes when the person does not see the booking any more.
 */
@Injectable()
export class OpenedBookingCardBuilder
  implements TelegramCardBuilder, OnModuleInit
{
  private readonly frontendDomain: string;

  constructor(
    private readonly cards: TelegramCardsService,
    private readonly access: OpenedBookingAccess,
    private readonly history: BookingHistoryReadService,
    private readonly clients: ClientsService,
    private readonly reader: StaffNoticeReader,
    private readonly places: StaffNotificationPlaceService,
    private readonly texts: StaffNotificationTextService,
    config: ConfigService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  onModuleInit(): void {
    this.cards.registerBuilder(TelegramCardKind.BOOKING, this);
  }

  /** Checked when it was opened; a number of a client must go from the chat of a closed business too. */
  sendsWhenClosed(): boolean {
    return true;
  }

  withdrawn(card: TelegramCard): TelegramScreen {
    return { kind: 'booking', data: gone(card) };
  }

  async build(
    card: TelegramCard,
    userId: string,
    now: Date,
  ): Promise<TelegramScreen | null> {
    const booking = await this.reader.cardBooking(card.bookingId!);
    const location =
      booking && (await this.reader.location(booking.locationId));
    if (!booking || !location || location.deletedAt)
      return { kind: 'booking', data: gone(card) };
    const reader = await this.access.reader(userId, booking);
    if (!reader)
      return {
        kind: 'booking',
        data: {
          ...gone(card),
          version: String(booking.version),
          text: cardText(bookingTitle(booking, now)),
        },
      };
    const context: Context = {
      ...this.texts.context(location, now),
      byClient: false,
      place: await this.places.label(card, location, reader),
    };
    const [client, phone, actions, hint] = await Promise.all([
      this.client(card.brandId, booking, reader, context),
      this.access.phone(reader, card.brandId, booking),
      this.access.actions(reader, booking, now),
      this.hint(reader, booking, context),
    ]);
    const text = openedBookingText(booking, location, context);
    return {
      kind: 'booking',
      data: {
        id: card.id,
        brand: card.brandId,
        version: String(booking.version),
        text: {
          ...text,
          place:
            [text.place, client.visits].filter(Boolean).join(' · ') || null,
        },
        phone,
        note: booking.internalNotes?.trim() || null,
        clientNote: client.note,
        hint: actions.length ? null : hint,
        actions,
        canRepeat: !!booking.clientId && this.access.canBook(reader, booking),
        client: (card.payload as unknown as OpenedBookingPayload).clientId,
        url: staffNotificationUrl(
          staffNotificationPath(
            bookingLink(booking.locationId, booking.id),
            card.brandId,
          ),
          null,
          this.frontendDomain,
        ),
      },
    };
  }

  /** The history and the note of the client, for those who read clients of the business. */
  private async client(
    brandId: string,
    booking: StaffNoticeCardBooking,
    reader: TokenPayloadDto,
    { timezone, now }: Context,
  ): Promise<{ visits: string | null; note: string | null }> {
    const { clientId, locationId, startAt } = booking;
    if (!clientId || !this.access.readsClients(reader, brandId))
      return { visits: null, note: null };
    const [summary, client] = await Promise.all([
      this.history.clientSummary(locationId, clientId, now),
      this.clients.findInBrand(brandId, clientId),
    ]);
    // «первый визит» of a visit that is over would be wrong: it is counted itself.
    const visits =
      startAt > now || summary.visits
        ? clientVisitsText(summary, { timezone, now })
        : null;
    return {
      visits:
        [visits, noShowsText(summary.noShows)].filter(Boolean).join(', ') ||
        null,
      note: client.notes?.trim() || null,
    };
  }

  /** The no-show people look for on the day of the visit: Klendo has completed it by itself. */
  private async hint(
    reader: TokenPayloadDto,
    booking: StaffNoticeCardBooking,
    { timezone, now }: Context,
  ): Promise<string | null> {
    const isToday =
      TimeUtils.zonedDateStr(booking.startAt, timezone) ===
      TimeUtils.zonedDateStr(now, timezone);
    return isToday &&
      booking.status === BookingStatus.COMPLETED &&
      (await this.access.canManage(reader, booking))
      ? 'Визит завершён. Неявку отметит управляющий.'
      : null;
  }
}

/** Nothing of the client is left. */
function gone({
  id,
  brandId,
}: Pick<TelegramCard, 'id' | 'brandId'>): TelegramBookingScreen {
  return {
    id,
    brand: brandId,
    version: '0',
    text: cardText({ tone: 'bad', title: 'Записи больше нет' }),
    phone: null,
    note: null,
    clientNote: null,
    hint: null,
    actions: [],
    canRepeat: false,
    client: null,
    url: null,
  };
}
