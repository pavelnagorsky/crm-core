import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotQuestions } from '../../client-bot/services/client-bot-questions.service.js';
import { ANSWER_DELAY_MS } from '../constants/dialog-queue.constants.js';
import { DialogQueue } from './dialog-queue.service.js';
import { DialogRequests } from './dialog-requests.service.js';

/**
 * When to answer, and the ends of a question without the AI. A new message moves `answerAt`, so whatever was begun for
 * the previous moment does nothing.
 */
@Injectable()
export class DialogIntake {
  constructor(
    private readonly db: DatabaseService,
    private readonly queue: DialogQueue,
    private readonly requests: DialogRequests,
    private readonly questions: ClientBotQuestions,
    private readonly messages: ClientBotMessages,
  ) {}

  /** The person has written. */
  async ask(chatId: string, messageId: string, now: Date): Promise<void> {
    const answerAt = new Date(now.getTime() + ANSWER_DELAY_MS);
    await this.schedule(chatId, messageId, answerAt);
  }

  /** What the question waited for is here. False: nothing of the last day waits. */
  async resume(chatId: string, now = new Date()): Promise<boolean> {
    const waits = await this.questions.hasWaiting(chatId, now);
    if (waits) await this.schedule(chatId, null, now);
    return waits;
  }

  /** Questions whose jobs are lost. */
  async requeueOverdue(now = new Date()): Promise<number> {
    const overdue = await this.questions.overdue(now);
    for (const { chatId, answerAt } of overdue)
      await this.queue.send({ chatId, answerAt: answerAt.toISOString() }, now);
    return overdue.length;
  }

  /** The words of the server instead of those of the AI. */
  async answer(
    chatId: string,
    answerAt: Date,
    answer: ClientBotAnswer,
  ): Promise<void> {
    await this.say(chatId, answerAt, answer, () => this.questions.drop(chatId));
  }

  /** The person has to give something first: the question waits for `resume`. */
  async askFirst(
    chatId: string,
    answerAt: Date,
    answer: ClientBotAnswer,
  ): Promise<void> {
    await this.say(chatId, answerAt, answer, () => this.questions.hold(chatId));
  }

  /** The question ends without an answer from here. False: it has moved on. */
  async drop(chatId: string, answerAt: Date): Promise<boolean> {
    return this.within(async () => {
      if (!(await this.questions.isCurrent(chatId, answerAt))) return false;
      await this.questions.drop(chatId);
      return true;
    });
  }

  private async say(
    chatId: string,
    answerAt: Date,
    answer: ClientBotAnswer,
    end: () => Promise<void>,
  ): Promise<void> {
    const draft = await this.messages.draftOf(chatId, answer);
    const messageId = await this.within(async () => {
      if (!(await this.questions.isCurrent(chatId, answerAt))) return null;
      await end();
      return this.messages.queue(draft);
    });
    if (messageId) await this.messages.deliver(messageId);
  }

  private async schedule(
    chatId: string,
    messageId: string | null,
    answerAt: Date,
  ): Promise<void> {
    await this.within(async () => {
      await this.questions.wait(chatId, messageId, answerAt);
      // Started again with both messages.
      await this.requests.stopRunning(chatId);
      await this.queue.send(
        { chatId, answerAt: answerAt.toISOString() },
        answerAt,
      );
    });
  }

  private within<T>(run: () => Promise<T>): Promise<T> {
    return this.db.$transaction(run, { retryLabel: 'client question' });
  }
}
