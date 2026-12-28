import { Injectable } from '@nestjs/common';
import { BrandService } from '../../brand/services/brand.service.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotLinks } from '../../client-bot/services/client-bot-links.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { ClientBotSettingsService } from '../../client-bot/services/client-bot-settings.service.js';
import { ClientVisitsReadService } from '../../bookings/services/read/client-visits-read.service.js';
import { BookingMessageKind } from '../../client-notifications/telegram/enums/booking-message-kind.enum.js';
import { bookingMessageDraft } from '../../client-notifications/telegram/rules/booking-message-draft.js';
import { newMessage } from '../rules/step-of.js';
import { greetingScreen } from '../rules/welcome-screens.js';
import { PlaceGuide } from '../services/place-guide.service.js';

/** «Начать», also by a link: to a booking, a location, a service or a master. */
@Injectable()
export class StartHandler implements ClientBotHandler {
  readonly keys = [ClientBotEventType.START] as const;

  constructor(
    private readonly links: ClientBotLinks,
    private readonly brands: BrandService,
    private readonly settings: ClientBotSettingsService,
    private readonly chats: ClientBotChats,
    private readonly messages: ClientBotMessages,
    private readonly visits: ClientVisitsReadService,
    private readonly guide: PlaceGuide,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<null> {
    const { chat, event, receivedId, now } = turn;
    if (event.type !== ClientBotEventType.START) return null;
    const { brandId } = chat.bot;
    const link =
      event.code === null
        ? null
        : await this.links.open(event.code, { id: chat.id, brandId }, now);
    const [name, { greeting }] = await Promise.all([
      this.brands.findName(brandId),
      this.settings.of(brandId),
    ]);
    await this.messages.answer(chat.id, {
      screen: greetingScreen(name ?? '', greeting),
    });
    if (link?.bookingId && (await this.showBooking(turn, link.bookingId)))
      return null;
    const target = {
      locationId: link?.locationId,
      serviceId: link?.serviceId,
      staffId: link?.staffId,
      source: link?.source,
    };
    if (receivedId) await this.messages.noteStart(receivedId, target);
    if (target.locationId)
      await this.chats.chooseLocation(chat.id, target.locationId);
    await this.guide.invite(newMessage(turn), target);
    return null;
  }

  /** «Буду напоминать здесь». False: the booking is gone. */
  private async showBooking(
    { chat, now }: ClientBotTurn,
    bookingId: string,
  ): Promise<boolean> {
    const booking = await this.visits.find(
      {
        brandId: chat.bot.brandId,
        clientId: null,
        bookingIds: [bookingId],
      },
      bookingId,
    );
    if (!booking || booking.startAt <= now) return false;
    // Every «Start» by the link shows the booking: a repeat of the update is dropped at the entrance.
    await this.messages.send({
      ...bookingMessageDraft(chat.id, BookingMessageKind.LINKED, booking),
      dedupeKey: undefined,
    });
    return true;
  }
}
