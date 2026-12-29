import { Injectable } from '@nestjs/common';
import { ClientBotAuthor, ClientBotMessage } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientBotEventType } from '../enums/client-bot-event-type.enum.js';
import { SAID, SAID_SQL } from '../rules/said.js';

const WORDS = [ClientBotEventType.TEXT, ClientBotEventType.PHOTO].map((type) =>
  type.toUpperCase(),
);

/** Chats as people of the salon read them: only what has really been said. */
@Injectable()
export class ClientBotHistory {
  constructor(private readonly db: DatabaseService) {}

  /** From new to old; `before` is the oldest message shown already. */
  async page(
    chatId: string,
    before: string | undefined,
    take: number,
  ): Promise<ClientBotMessage[]> {
    const last =
      before &&
      (await this.db.clientBotMessage.findFirst({
        where: { id: before, chatId },
        select: { id: true, createdAt: true },
      }));
    return this.db.clientBotMessage.findMany({
      where: {
        AND: [
          { chatId },
          SAID,
          last
            ? {
                OR: [
                  { createdAt: { lt: last.createdAt } },
                  { createdAt: last.createdAt, id: { lt: last.id } },
                ],
              }
            : {},
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  /**
   * The last message of each chat, by chat id; of `waiting` chats the last words of the client: that is what waits for
   * an answer, not «Передал администратору». Raw: a nested `take` would load every message of the chats.
   */
  async lastByChat(
    chatIds: string[],
    waiting: string[],
  ): Promise<Map<string, ClientBotMessage>> {
    if (!chatIds.length) return new Map();
    const last = await this.db.$queryRaw<{ id: string }[]>`
      SELECT "message"."id"
      FROM unnest(${chatIds}::text[]) AS "chat"("id")
      CROSS JOIN LATERAL (
        SELECT "id"
        FROM "ClientBotMessage"
        WHERE "chatId" = "chat"."id"
          AND ${SAID_SQL}
        ORDER BY
          ("author" = 'CLIENT' AND "chatId" = ANY(${waiting}::text[])) DESC,
          "createdAt" DESC,
          "id" DESC
        LIMIT 1
      ) AS "message"`;
    const messages = await this.db.clientBotMessage.findMany({
      where: { id: { in: last.map(({ id }) => id) } },
    });
    return new Map(messages.map((message) => [message.chatId, message]));
  }

  /** When the client sent these words or this photo; null: this chat has no such message. */
  async saidAt(chatId: string, messageId: string): Promise<Date | null> {
    const message = await this.db.clientBotMessage.findFirst({
      where: {
        id: messageId,
        chatId,
        author: ClientBotAuthor.CLIENT,
        kind: { in: WORDS },
      },
      select: { createdAt: true },
    });
    return message?.createdAt ?? null;
  }

  /** Null: this chat has no such photo. */
  async photoKey(chatId: string, messageId: string): Promise<string | null> {
    const message = await this.db.clientBotMessage.findFirst({
      where: { id: messageId, chatId },
      select: { photoKey: true },
    });
    return message?.photoKey ?? null;
  }
}
