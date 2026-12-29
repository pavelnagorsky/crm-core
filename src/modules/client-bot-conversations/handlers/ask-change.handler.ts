import { Injectable } from '@nestjs/common';
import { ClientChangeWay } from '../../bookings/enums/client-change-way.enum.js';
import {
  HOUR_MS,
  OLD_BUTTON,
} from '../../client-bot/constants/client-bot.constants.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { OwnVisit } from '../../client-bot-booking/interfaces/own-visit.interface.js';
import { newMessage } from '../../client-bot-booking/rules/step-of.js';
import { OwnVisits } from '../../client-bot-booking/services/own-visits.service.js';
import { changeWish } from '../rules/change-wish.js';
import { ClientConversations } from '../services/client-conversations.service.js';

const ALREADY_ASKED = 'Уже передали администратору';

/** «Попросить перенести», «Попросить отменить»: a visit only the salon may change goes to its people as a question. */
@Injectable()
export class AskChangeHandler implements ClientBotHandler {
  readonly keys = ['press:askMove', 'press:askCancel'] as const;

  constructor(
    private readonly own: OwnVisits,
    private readonly messages: ClientBotMessages,
    private readonly conversations: ClientConversations,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<string | null> {
    const { event } = turn;
    if (event.type !== ClientBotEventType.PRESS) return null;
    const { press } = event;
    if (press.do !== 'askMove' && press.do !== 'askCancel') return null;
    const action = press.do === 'askMove' ? 'move' : 'cancel';
    const step = newMessage(turn);
    const visit = await this.own.find(step, press.id);
    if (!visit) return OLD_BUTTON;
    // The salon has moved the visit or changed its rules since.
    if (visit.changeWay !== ClientChangeWay.ASK) {
      if (action === 'move') await this.own.offerMove(step, press.id);
      else await this.own.askCancel(step, press.id);
      return null;
    }
    return this.ask(turn, visit, action);
  }

  private async ask(
    turn: ClientBotTurn,
    visit: OwnVisit,
    action: 'move' | 'cancel',
  ): Promise<string | null> {
    const { chat, isTest, now } = turn;
    const { id, locationId, startAt } = visit.booking;
    const step = { ...newMessage(turn), chat: { ...chat, locationId } };
    if (isTest) {
      await this.conversations.ask(step, { at: locationId });
      return null;
    }
    const hour = Math.floor(now.getTime() / HOUR_MS);
    const said = await this.messages.noteSaid(
      chat.id,
      changeWish(action, visit, now),
      `${id}:${startAt.getTime()}:${action}:${hour}`,
    );
    if (!said) return ALREADY_ASKED;
    try {
      if (!(await this.conversations.ask(step, { at: locationId })))
        await this.messages.forgetSaid(said);
    } catch (error) {
      await this.messages.forgetSaid(said);
      throw error;
    }
    return null;
  }
}
