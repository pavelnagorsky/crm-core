import { Injectable } from '@nestjs/common';
import { OLD_BUTTON } from '../../client-bot/constants/client-bot.constants.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { MoveChoice } from '../interfaces/move-choice.type.js';
import { inPlace, newMessage } from '../rules/step-of.js';
import { OwnVisits } from '../services/own-visits.service.js';

/** «Мои записи», «Перенести», «Отменить». They work also in a bot switched off: the bookings are of the person. */
@Injectable()
export class OwnVisitsHandler implements ClientBotHandler {
  readonly keys = [
    'press:bookings',
    'press:open',
    'press:move',
    'press:cancel',
    'press:cancelYes',
    'press:keep',
    'choice:moveDay',
    'choice:moveTo',
    'choice:moveYes',
  ] as const;
  readonly worksWhenClosed = true;

  constructor(
    private readonly own: OwnVisits,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<string | null> {
    return (await this.act(turn)) ? null : OLD_BUTTON;
  }

  private async act(turn: ClientBotTurn): Promise<boolean> {
    if (turn.event.type !== ClientBotEventType.PRESS) return false;
    const { press } = turn.event;
    switch (press.do) {
      case 'bookings':
        await this.own.list(newMessage(turn));
        return true;
      case 'open':
        return this.own.show(newMessage(turn), press.id);
      // The message with the visit stays as it is: the question goes under it.
      case 'move':
        return this.own.offerMove(newMessage(turn), press.id);
      case 'cancel':
        return this.own.askCancel(newMessage(turn), press.id);
      case 'cancelYes':
        return this.own.cancel(inPlace(turn), press.id);
      case 'keep':
        return this.own.show(inPlace(turn), press.id);
      case 'choice':
        return this.choose(turn);
      default:
        return false;
    }
  }

  private choose(turn: ClientBotTurn): Promise<boolean> {
    const choice = turn.choice as unknown as MoveChoice;
    const step = inPlace(turn);
    switch (choice.do) {
      case 'moveDay': {
        const { do: _do, bookingId, ...wish } = choice;
        return this.own.offerMove(step, bookingId, wish);
      }
      case 'moveTo':
        return this.own.askMove(step, choice.bookingId, choice.to);
      case 'moveYes':
        return this.own.move(step, choice.bookingId, choice.to);
    }
  }
}
