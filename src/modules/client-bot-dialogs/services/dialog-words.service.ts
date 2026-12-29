import { Injectable } from '@nestjs/common';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotPhones } from '../../client-bot/services/client-bot-phones.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { newMessage } from '../../client-bot-booking/rules/step-of.js';
import { VisitBooking } from '../../client-bot-booking/services/visit-booking.service.js';
import { ClientConversations } from '../../client-bot-conversations/services/client-conversations.service.js';
import { needsPerson } from '../rules/needs-person.js';
import { DialogSignals } from './dialog-signals.service.js';
import { DialogIntake } from './dialog-intake.service.js';

/** Whose the words of a person are: of somebody of the salon, of a card that asks for a name, or of the AI. */
@Injectable()
export class DialogWords {
  constructor(
    private readonly conversations: ClientConversations,
    private readonly booking: VisitBooking,
    private readonly intake: DialogIntake,
    private readonly signals: DialogSignals,
    private readonly phones: ClientBotPhones,
    private readonly registry: ClientBotRegistry,
  ) {}

  /** `messageId`: the row with these words, typed or said by a button. */
  async take(
    turn: ClientBotTurn,
    text: string,
    messageId: string,
  ): Promise<void> {
    const { chat, now } = turn;
    if (chat.mutedAt) return;
    const words: ClientBotTurn = {
      ...turn,
      event: { type: ClientBotEventType.TEXT, text } as ClientBotTurn['event'],
      receivedId: messageId,
    };
    if (await this.conversations.takeText(words)) return;
    // «Опаздываю» is not the name a card asks for.
    if (needsPerson([text])) await this.booking.forgetName(chat.id);
    else if (await this.booking.takeText(newMessage(words), text)) return;
    await this.intake.ask(chat.id, messageId, now);
    // The answer starts a moment later, after the words that may follow; the person sees at once that it is on its way.
    if (await this.isForAi(turn)) this.signals.type(chat);
  }

  private async isForAi({
    chat,
    isTest,
    now,
  }: ClientBotTurn): Promise<boolean> {
    const guest = await this.phones.guestOf(chat.id, undefined, now);
    return this.registry.acceptsDialogs(chat.bot.brandId, {
      isGuest: !guest,
      isTest,
    });
  }
}
