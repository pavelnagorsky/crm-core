import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BookingStatus,
  CancelledBy,
  StaffNotificationKind,
  TelegramCard,
} from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { canReadBrandClients } from '../../access/utils/can-read-brand-clients.js';
import { mayInvite } from '../../access/utils/may-invite.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { BookingHistoryReadService } from '../../bookings/services/read/booking-history-read.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardBuilder } from '../../telegram/interfaces/telegram-card-builder.interface.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { TelegramScreen } from '../../telegram/interfaces/telegram-screen.type.js';
import { TelegramCabinetLinks } from '../../telegram/services/telegram-cabinet-links.service.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { StaffBookingCardState } from '../enums/staff-booking-card-state.enum.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { StaffNoticeCardPayload } from '../interfaces/staff-notice-card-payload.interface.js';
import { StaffNoticeViewer } from '../interfaces/staff-notice-viewer.interface.js';
import { StaffNotificationBookingData } from '../interfaces/staff-notification-booking-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { clientVisitsText } from '../rules/client-visits-text.rules.js';
import {
  answeredBy,
  bookingCardState,
  bookingCardView,
  isExpected,
  waitedBy,
} from '../rules/staff-booking-card.rules.js';
import {
  staffNotificationPath,
  staffNotificationUrl,
} from '../rules/staff-notification-path.rules.js';
import { staffNotificationText } from '../texts/staff-notification.text.js';
import { StaffCardAssistant } from './staff-card-assistant.service.js';
import { StaffNoticeCardAccess } from './staff-notice-card-access.service.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';
import { StaffNotificationPlaceService } from './staff-notification-place.service.js';
import { StaffNotificationTextService } from './staff-notification-text.service.js';

type CardScreen = Extract<TelegramScreen, { kind: 'card' }>;
type CardData = CardScreen['data'];

/**
 * The Telegram card of a notification. Everything it needs is in the payload, so it outlives the row of the bell. A card
 * about a booking shows the booking as it is now; one already in the chat always gets a true final view, without actions
 * and links when the person has lost the access.
 */
@Injectable()
export class StaffNoticeCardBuilder
  implements TelegramCardBuilder, OnModuleInit
{
  private readonly frontendDomain: string;

  constructor(
    private readonly cards: TelegramCardsService,
    private readonly access: StaffNoticeCardAccess,
    private readonly assistant: StaffCardAssistant,
    private readonly bookingAccess: BookingAccessService,
    private readonly history: BookingHistoryReadService,
    private readonly reader: StaffNoticeReader,
    private readonly places: StaffNotificationPlaceService,
    private readonly texts: StaffNotificationTextService,
    private readonly pages: TelegramCabinetLinks,
    config: ConfigService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  onModuleInit(): void {
    this.cards.registerBuilder(TelegramCardKind.NOTICE, this);
  }

  /**
   * The reminder to pay reaches the owner although the business is closed. A card the person asked for was checked then:
   * an administrator of Klendo works in a closed business too.
   */
  sendsWhenClosed(card: TelegramCard): boolean {
    const { onRequest, data } = payloadOf(card);
    return onRequest || data.kind === StaffNotificationKind.SUBSCRIPTION_NOTICE;
  }

  async build(
    card: TelegramCard,
    userId: string,
    now: Date,
  ): Promise<CardScreen | null> {
    const [active, viewer] = await Promise.all([
      this.places.find(card),
      this.access.viewer(card, userId),
    ]);
    if (!isSent(card) && (!active || !viewer)) return null;
    const location =
      active ??
      (card.locationId ? await this.reader.location(card.locationId) : null);
    if (!location) return null;
    const payload = payloadOf(card);
    const context: StaffNotificationTextContext = {
      ...this.texts.context(location, now),
      byClient: payload.byClient,
      place: viewer
        ? await this.places.label(card, location, viewer.principal)
        : location.name,
    };
    const data = card.bookingId
      ? await this.bookingCard(card, card.bookingId, viewer, context)
      : await this.noticeCard(card, viewer, context);
    return data && { kind: 'card', data };
  }

  /** A notification that stays as it was: the words of the payload. */
  private async noticeCard(
    card: TelegramCard,
    viewer: StaffNoticeViewer | null,
    context: StaffNotificationTextContext,
  ): Promise<CardData> {
    const { data, reviewId } = payloadOf(card);
    const readsReview =
      viewer &&
      reviewId &&
      card.locationId &&
      this.bookingAccess.canReadReview(viewer.principal, card.locationId);
    if (!readsReview)
      return this.cardData(card, viewer, staffNotificationText(data, context));
    const review = await this.reader.reviewForCard(reviewId);
    const answers =
      review?.unanswered &&
      (await this.assistant.answersReviews(
        viewer.principal,
        { brandId: card.brandId, locationId: card.locationId! },
        context.now,
      ));
    return {
      ...this.cardData(card, viewer, {
        ...staffNotificationText(data, context),
        quote: review?.text ?? null,
      }),
      actions: answers ? ['reviewReply'] : [],
    };
  }

  /** The booking as it is now; null: a card not sent yet has nothing to say any more. */
  private async bookingCard(
    card: TelegramCard,
    bookingId: string,
    viewer: StaffNoticeViewer | null,
    context: StaffNotificationTextContext,
  ): Promise<CardData | null> {
    const sent = payloadOf(card).data as StaffNotificationBookingData;
    const booking = await this.reader.cardBooking(bookingId);
    if (!booking)
      return isSent(card)
        ? this.cardData(
            card,
            null,
            staffNotificationText(
              { ...sent, kind: StaffNotificationKind.BOOKING_CANCELLED },
              { ...context, byClient: false },
            ),
          )
        : null;
    const reader =
      viewer && this.access.seesBooking(viewer, booking) ? viewer : null;
    if (!isSent(card) && (!reader || isOutdated(sent, booking, context.now)))
      return null;

    const view = bookingCardView(sent, booking, context);
    // Without the access only the state is told: the facts stay those the person was sent.
    if (!reader)
      return this.cardData(card, null, {
        ...staffNotificationText(sent, context),
        tone: view.text.tone,
        title: view.text.title,
      });
    const live =
      view.state === StaffBookingCardState.WAITING ||
      view.state === StaffBookingCardState.ACTIVE;
    const readsClients = canReadBrandClients(reader.principal, card.brandId);
    const tellsClient = live && !view.answered && readsClients;
    const [note, actions] = await Promise.all([
      view.answered
        ? (isLate(sent) ? waitedBy : answeredBy)(
            booking,
            context.timezone,
            context.now,
          )
        : tellsClient
          ? this.visits(booking, context)
          : null,
      this.access.actions(reader, booking, sent, context.now),
    ]);
    const freed = isFreed(view.state, booking, context.now)
      ? {
          location: booking.locationId,
          day: TimeUtils.zonedDateStr(booking.startAt, context.timezone),
        }
      : null;
    const invites =
      freed &&
      mayInvite(reader.principal, {
        brandId: card.brandId,
        locationId: freed.location,
      });
    return {
      ...this.cardData(card, reader, {
        ...view.text,
        lines: freed
          ? [...view.text.lines, 'Это время снова свободно']
          : view.text.lines,
        quote:
          (tellsClient && booking.notes?.trim()) ||
          (readsClients &&
            isCancelledByClient(view.state, booking) &&
            booking.cancellationReason?.trim()) ||
          null,
        place: [context.place, note].filter(Boolean).join(' · ') || null,
      }),
      version: String(booking.version),
      actions: invites ? [...actions, 'invite'] : actions,
      opens: booking.deleted ? null : booking.id,
      phoneUnverified: live && !view.answered && booking.phoneUnverified,
      freed,
    };
  }

  /** Only before the visit: then it is one of those counted. */
  private async visits(
    booking: StaffNoticeCardBooking,
    { timezone, now }: StaffNotificationTextContext,
  ): Promise<string | null> {
    if (!booking.clientId || !isAhead(booking, now)) return null;
    const summary = await this.history.clientSummary(
      booking.locationId,
      booking.clientId,
      now,
    );
    return clientVisitsText(summary, { timezone, now });
  }

  private cardData(
    card: TelegramCard,
    viewer: StaffNoticeViewer | null,
    text: TelegramCardText,
  ): CardData {
    const { data, link, notificationId } = payloadOf(card);
    return {
      id: card.id,
      version: null,
      text,
      actions: [],
      phoneUnverified: false,
      url: viewer
        ? staffNotificationUrl(
            staffNotificationPath(link, card.brandId),
            notificationId,
            this.frontendDomain,
          )
        : null,
      supportUrl:
        // A trial gets more with the plan: the page of the subscription is enough.
        viewer &&
        data.kind === StaffNotificationKind.AI_NOTICE &&
        data.requests.renewsOn
          ? this.pages.support()
          : null,
      freed: null,
      links: viewer ? this.botLinks(card) : [],
      opens: null,
    };
  }

  /** What mends the bot of the business. */
  private botLinks(card: TelegramCard): CardData['links'] {
    const { data } = payloadOf(card);
    if (data.kind !== StaffNotificationKind.CLIENT_BOT_NOTICE) return [];
    return [
      {
        label:
          data.trouble === 'BROKEN' ? 'Подключить снова' : 'Создать нового',
        url: this.pages.clientBot(card.brandId),
      },
    ];
  }
}

function payloadOf(
  card: Pick<TelegramCard, 'payload'>,
): StaffNoticeCardPayload {
  return card.payload as unknown as StaffNoticeCardPayload;
}

function isSent(card: TelegramCard): boolean {
  return card.messageId !== null;
}

function isLate({ kind }: StaffNotificationBookingData): boolean {
  return kind === StaffNotificationKind.CLIENT_LATE;
}

/** Not worth sending: the request was answered or its time passed, the visit was cancelled or brought back. */
function isOutdated(
  sent: StaffNotificationBookingData,
  booking: StaffNoticeCardBooking,
  now: Date,
): boolean {
  // A request whose time has passed is late as well.
  if (isLate(sent)) return !booking.late || !isExpected(booking);
  const state = bookingCardState(booking, now);
  if (sent.kind === StaffNotificationKind.BOOKING_CANCELLED)
    return state !== StaffBookingCardState.CANCELLED;
  const asks =
    sent.kind === StaffNotificationKind.BOOKING_REQUESTED ||
    sent.awaitsConfirmation === true;
  if (asks) return state !== StaffBookingCardState.WAITING;
  return (
    state === StaffBookingCardState.CANCELLED ||
    state === StaffBookingCardState.EXPIRED
  );
}

function isAhead(
  { status, startAt }: StaffNoticeCardBooking,
  now: Date,
): boolean {
  return (
    (status === BookingStatus.PENDING || status === BookingStatus.CONFIRMED) &&
    startAt > now
  );
}

function isCancelledByClient(
  state: StaffBookingCardState,
  { deleted, cancelledBy }: StaffNoticeCardBooking,
): boolean {
  return (
    state === StaffBookingCardState.CANCELLED &&
    !deleted &&
    cancelledBy === CancelledBy.CLIENT
  );
}

/** A client cancelled a visit that has not started: the master has the time back. A class keeps its time. */
function isFreed(
  state: StaffBookingCardState,
  booking: StaffNoticeCardBooking,
  now: Date,
): boolean {
  return (
    isCancelledByClient(state, booking) &&
    !booking.groupSessionId &&
    booking.startAt > now
  );
}
