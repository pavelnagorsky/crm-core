import { Injectable } from '@nestjs/common';
import {
  ClientBotAuthor,
  ClientBotMessageStatus,
  Prisma,
} from '@prisma/client';
import { subHours, subMinutes } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientBotEventType } from '../enums/client-bot-event-type.enum.js';

const { RECEIVED, UNANSWERED } = ClientBotMessageStatus;
const TEXT = ClientBotEventType.TEXT.toUpperCase();
/** Older words are not answered: the person has long gone. */
const ANSWERED_WITHIN_HOURS = 24;
/** The job of an answer has not come. */
const OVERDUE_MINUTES = 1;
const OVERDUE_PER_RUN = 200;

/**
 * Words of people the bot has to answer. A text waits while it is UNANSWERED; `ClientBotChat.answerAt` is when the bot
 * answers all that wait. Null with waiting texts: an answer is being made, or the person has to give something first (the
 * phone, the location), then `answerAt` is set again. The row of the chat goes first in every change.
 */
@Injectable()
export class ClientBotQuestions {
  constructor(private readonly db: DatabaseService) {}

  /** `messageId`: the new words; null: those that wait already. */
  async wait(
    chatId: string,
    messageId: string | null,
    answerAt: Date,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.setAnswerAt(chatId, answerAt, tx);
    if (messageId)
      await tx.clientBotMessage.updateMany({
        where: { id: messageId, chatId, status: RECEIVED },
        data: { status: UNANSWERED },
      });
  }

  /** The people of the salon leave the words written from `since` on to the bot. */
  async giveBack(
    chatId: string,
    since: Date,
    answerAt: Date,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.setAnswerAt(chatId, answerAt, tx);
    await tx.clientBotMessage.updateMany({
      where: {
        chatId,
        author: ClientBotAuthor.CLIENT,
        kind: TEXT,
        status: RECEIVED,
        createdAt: { gte: since },
      },
      data: { status: UNANSWERED },
    });
  }

  /** Whether `answerAt` is still the time of the last words. The row stays locked. */
  async isCurrent(
    chatId: string,
    answerAt: Date,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    await this.lock(chatId, tx);
    return (
      (await tx.clientBotChat.count({ where: { id: chatId, answerAt } })) > 0
    );
  }

  /**
   * The right to speak: words written up to `until` still wait. Whoever has answered or dropped them meanwhile has taken
   * it. The row of the chat stays locked.
   */
  async mayAnswer(
    chatId: string,
    until: Date,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    await this.lock(chatId, tx);
    return (
      (await tx.clientBotMessage.count({
        where: { chatId, status: UNANSWERED, createdAt: { lte: until } },
      })) > 0
    );
  }

  async lock(chatId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.$queryRaw`SELECT "id" FROM "ClientBotChat" WHERE "id" = ${chatId} FOR UPDATE`;
  }

  /** An answer is being made, or the person is asked for something first: the texts go on waiting. */
  async hold(chatId: string, tx: Prisma.TransactionClient): Promise<void> {
    await this.setAnswerAt(chatId, null, tx);
  }

  /** Nothing is left to the bot: it is answered, or the person is not answered at all. */
  async drop(chatId: string, tx: Prisma.TransactionClient): Promise<void> {
    await this.setAnswerAt(chatId, null, tx);
    await this.settle(chatId, null, tx);
  }

  /** `until`: later words wait for the next answer; null: all of them are answered. */
  async settle(
    chatId: string,
    until: Date | null,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.clientBotMessage.updateMany({
      where: {
        chatId,
        status: UNANSWERED,
        ...(until && { createdAt: { lte: until } }),
      },
      data: { status: RECEIVED },
    });
  }

  async hasWaiting(chatId: string, now: Date): Promise<boolean> {
    const waiting = await this.db.clientBotMessage.count({
      where: {
        chatId,
        status: UNANSWERED,
        createdAt: { gt: subHours(now, ANSWERED_WITHIN_HOURS) },
      },
    });
    return waiting > 0;
  }

  /** Those whose job was lost. */
  async overdue(now: Date): Promise<{ chatId: string; answerAt: Date }[]> {
    const chats = await this.db.clientBotChat.findMany({
      where: { answerAt: { lt: subMinutes(now, OVERDUE_MINUTES) } },
      select: { id: true, answerAt: true },
      orderBy: { answerAt: 'asc' },
      take: OVERDUE_PER_RUN,
    });
    return chats.map(({ id, answerAt }) => ({
      chatId: id,
      answerAt: answerAt!,
    }));
  }

  private async setAnswerAt(
    chatId: string,
    answerAt: Date | null,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.clientBotChat.update({
      where: { id: chatId },
      data: { answerAt },
    });
  }
}
