import { Injectable } from '@nestjs/common';
import { ClientBotConversation, Prisma } from '@prisma/client';
import { ClientBotQuestions } from '../../client-bot/services/client-bot-questions.service.js';
import { ClientBotWords } from '../../client-bot/services/client-bot-words.service.js';
import { leftSince } from '../rules/words-left.js';

/** What a client has written to a person of the salon and the person leaves to the bot. */
@Injectable()
export class WordsLeft {
  constructor(
    private readonly questions: ClientBotQuestions,
    private readonly words: ClientBotWords,
  ) {}

  /** Together with the end of the lead; `registry.resumeDialog` goes after the commit. False: the bot has nothing to answer. */
  async giveBack(
    { chatId, waitingSince }: ClientBotConversation,
    now: Date,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    if (!waitingSince) return false;
    const texts = await this.words.forBot(chatId, waitingSince, tx);
    const since = leftSince(
      texts.map(({ createdAt }) => createdAt),
      waitingSince,
    );
    if (since) await this.questions.giveBack(chatId, since, now, tx);
    return since !== null;
  }
}
