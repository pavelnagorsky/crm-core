import { Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { answersClients } from '../../client-bot/rules/client-bot-state.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotPhones } from '../../client-bot/services/client-bot-phones.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { chosenPlace } from '../rules/chosen-place.js';
import { newMessage } from '../rules/step-of.js';
import {
  badPhoneScreen,
  foreignPhoneScreen,
  phoneSavedScreen,
} from '../rules/welcome-screens.js';
import { BotPlaces } from '../services/bot-places.service.js';
import { OwnVisits } from '../services/own-visits.service.js';
import { VisitBooking } from '../services/visit-booking.service.js';

/** «Поделиться номером». What waited for the phone goes on; otherwise the bookings of this phone are shown. */
@Injectable()
export class PhoneHandler implements ClientBotHandler {
  readonly keys = [ClientBotEventType.CONTACT] as const;
  readonly worksWhenClosed = true;

  constructor(
    private readonly phones: ClientBotPhones,
    private readonly messages: ClientBotMessages,
    private readonly booking: VisitBooking,
    private readonly own: OwnVisits,
    private readonly places: BotPlaces,
    private readonly registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<null> {
    const { chat, event, isTest, now } = turn;
    if (event.type !== ClientBotEventType.CONTACT) return null;
    const say = (screen: ClientScreen) =>
      this.messages.answer(chat.id, { screen });
    // Any contact may be sent from the address book; only their own is confirmed by Telegram.
    if (event.userId !== chat.telegramUserId) {
      await say(foreignPhoneScreen());
      return null;
    }
    try {
      await this.phones.confirm(chat, event.phone, now);
    } catch (error) {
      if (
        !(error instanceof AppException) ||
        error.errorCode !== ErrorCode.CLIENT_BOT_PHONE_INVALID.code
      )
        throw error;
      const { brandId } = chat.bot;
      const [open, phone] = await Promise.all([
        this.places.open(brandId),
        this.places.phoneOf(brandId, chat.locationId),
      ]);
      await say(badPhoneScreen(phone, chosenPlace(open, chat.locationId)));
      return null;
    }
    await say(phoneSavedScreen());
    const step = newMessage(turn);
    const mayBook = isTest || answersClients(chat.bot);
    if (mayBook) {
      // Both may wait for the phone: a card and a question written after it.
      const hasCard = await this.booking.resume(step);
      const hasQuestion = await this.registry.resumeDialog(chat.id);
      if (hasCard || hasQuestion) return null;
    }
    await this.own.list(step);
    return null;
  }
}
