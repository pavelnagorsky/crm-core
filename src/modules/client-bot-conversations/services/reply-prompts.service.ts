import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { PROMPT_DAYS } from '../constants/conversation.constants.js';

/** Messages of the team bot a person replies to with words for a client. Owns ClientBotReplyPrompt. */
@Injectable()
export class ReplyPrompts {
  constructor(private readonly db: DatabaseService) {}

  async remember(
    linkId: string,
    messageId: number,
    conversationId: string,
  ): Promise<void> {
    await this.db.clientBotReplyPrompt.upsert({
      where: { linkId_messageId: { linkId, messageId } },
      create: { linkId, messageId, conversationId },
      update: { conversationId, createdAt: new Date() },
    });
  }

  /** Null: not a prompt, or an old one. */
  async conversationOf(
    linkId: string,
    messageId: number,
    now = new Date(),
  ): Promise<string | null> {
    const prompt = await this.db.clientBotReplyPrompt.findFirst({
      where: {
        linkId,
        messageId,
        createdAt: { gt: subDays(now, PROMPT_DAYS) },
      },
      select: { conversationId: true },
    });
    return prompt?.conversationId ?? null;
  }

  /** The Telegram of a person who has answered this conversation there; null: they do it in the cabinet. */
  async linkOf(
    conversationId: string,
    userId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string | null> {
    const prompt = await tx.clientBotReplyPrompt.findFirst({
      where: { conversationId, link: { userId } },
      select: { linkId: true },
    });
    return prompt?.linkId ?? null;
  }

  async deleteOld(now = new Date()): Promise<number> {
    const { count } = await this.db.clientBotReplyPrompt.deleteMany({
      where: { createdAt: { lt: subDays(now, PROMPT_DAYS) } },
    });
    return count;
  }
}
