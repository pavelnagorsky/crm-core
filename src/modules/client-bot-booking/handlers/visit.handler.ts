import { Injectable } from '@nestjs/common';
import { OLD_BUTTON } from '../../client-bot/constants/client-bot.constants.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { VisitChoice } from '../interfaces/visit-choice.type.js';
import { inPlace } from '../rules/step-of.js';
import { BotDrafts } from '../services/bot-drafts.service.js';
import { VisitBooking } from '../services/visit-booking.service.js';

/** Times of a new visit and the buttons of «Проверьте запись». */
@Injectable()
export class VisitHandler implements ClientBotHandler {
  readonly keys = [
    'choice:visit',
    'choice:times',
    'press:confirm',
    'press:otherTime',
    'press:noAbonement',
    'press:otherPerson',
    'press:rename',
    'press:backToVisit',
  ] as const;

  constructor(
    private readonly drafts: BotDrafts,
    private readonly booking: VisitBooking,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<string | null> {
    const { event, chat, now } = turn;
    if (event.type !== ClientBotEventType.PRESS) return null;
    const { press } = event;
    const step = inPlace(turn);
    if (press.do === 'choice') {
      const choice = turn.choice as unknown as VisitChoice;
      if (choice.do === 'visit')
        await this.booking.prepare(step, choice.locationId, choice.request);
      else
        await this.booking.offerTimesIn(
          step,
          choice.locationId,
          choice.request,
          choice.wish,
        );
      return null;
    }
    const draft =
      'id' in press && (await this.drafts.findLive(chat.id, press.id, now));
    if (!draft) {
      // Pressed twice, or the first press was cut short after the booking was made.
      const bookingId =
        press.do === 'confirm' &&
        (await this.drafts.bookingOf(chat.id, press.id));
      if (!bookingId) return OLD_BUTTON;
      await this.booking.tellBooked(step, press.id, bookingId);
      return null;
    }
    switch (press.do) {
      case 'confirm':
        return this.booking.confirm(step, draft);
      case 'otherTime':
        await this.booking.otherTime(step, draft);
        break;
      case 'noAbonement':
        await this.booking.withoutAbonement(step, draft);
        break;
      case 'rename':
        await this.booking.ask(step, draft, 'name');
        break;
      case 'otherPerson':
        await this.booking.ask(step, draft, 'forWhom');
        break;
      case 'backToVisit':
        await this.booking.backToCard(step, draft);
        break;
    }
    return null;
  }
}
