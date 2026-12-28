import { Injectable } from '@nestjs/common';
import { ClientBotConversationStatus } from '@prisma/client';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotHandler } from '../../client-bot/interfaces/client-bot-handler.interface.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { newMessage } from '../../client-bot-booking/rules/step-of.js';
import { PASSED, passedAnswer, photoQuestion } from '../rules/client-words.js';
import { ClientConversations } from '../services/client-conversations.service.js';

/** A photo: the bot does not see it, a person of the salon does. */
@Injectable()
export class PhotoHandler implements ClientBotHandler {
  readonly keys = [ClientBotEventType.PHOTO] as const;

  constructor(
    private readonly conversations: ClientConversations,
    private readonly messages: ClientBotMessages,
    registry: ClientBotRegistry,
  ) {
    registry.addHandler(this);
  }

  async handle(turn: ClientBotTurn): Promise<null> {
    const { chat, receivedId, isTest, now } = turn;
    if (chat.mutedAt || !receivedId) return null;
    if (this.conversations.isForAdmin(chat, now)) {
      await this.conversations.ask(newMessage(turn));
      return null;
    }
    const talk = isTest ? null : await this.conversations.addWords(chat, now);
    if (talk?.status === ClientBotConversationStatus.HUMAN) return null;
    // Everyone has given up on a released question: only a new call tells the team.
    const isExpected = !!talk && !talk.releasedAt;
    await this.messages.answer(
      chat.id,
      isExpected ? passedAnswer(PASSED) : { screen: photoQuestion(receivedId) },
    );
    return null;
  }
}
