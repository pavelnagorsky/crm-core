import { Injectable } from '@nestjs/common';
import { ClientBotAuthor, ClientBotMessage, Prisma } from '@prisma/client';
import { max, subHours } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientBotEventType } from '../enums/client-bot-event-type.enum.js';
import { ANSWERED, ANSWERED_BY_PERSON } from '../rules/answered.js';

const TEXT = ClientBotEventType.TEXT.toUpperCase();
const PHOTO = ClientBotEventType.PHOTO.toUpperCase();
/** What a person said right before the question belongs to it. */
const BEFORE_HOURS = 1;

/** What people say to the bots, and which of it nobody has answered. Presses and stickers are not words. */
@Injectable()
export class ClientBotWords {
  constructor(private readonly db: DatabaseService) {}

  /** The last words for a person of the salon, photos too: no person has answered them. The oldest first. */
  forPerson(
    chatId: string,
    askedAt: Date,
    take: number,
  ): Promise<ClientBotMessage[]> {
    return this.unanswered(
      { chatId, kind: { in: [TEXT, PHOTO] } },
      ANSWERED_BY_PERSON,
      askedAt,
      this.db,
      take,
    );
  }

  /** The texts the bot may answer: neither a person nor the AI has. The oldest first. */
  forBot(
    chatId: string,
    askedAt: Date,
    tx: Prisma.TransactionClient,
  ): Promise<ClientBotMessage[]> {
    return this.unanswered({ chatId, kind: TEXT }, ANSWERED, askedAt, tx);
  }

  /** Null: a photo without words, or nothing at all. */
  async lastText(
    chatId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string | null> {
    const last = await tx.clientBotMessage.findFirst({
      where: {
        chatId,
        author: ClientBotAuthor.CLIENT,
        kind: { in: [TEXT, PHOTO] },
      },
      orderBy: { createdAt: 'desc' },
      select: { text: true },
    });
    return last?.text ?? null;
  }

  private async unanswered(
    words: { chatId: string; kind: Prisma.ClientBotMessageWhereInput['kind'] },
    answered: Prisma.ClientBotMessageWhereInput,
    askedAt: Date,
    db: Prisma.TransactionClient,
    take?: number,
  ): Promise<ClientBotMessage[]> {
    const answer = await db.clientBotMessage.findFirst({
      where: { chatId: words.chatId, ...answered },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const since = subHours(askedAt, BEFORE_HOURS);
    const rows = await db.clientBotMessage.findMany({
      where: {
        ...words,
        author: ClientBotAuthor.CLIENT,
        createdAt: { gt: answer ? max([since, answer.createdAt]) : since },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
    return rows.reverse();
  }
}
