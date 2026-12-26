import { Injectable } from '@nestjs/common';
import { Client, ClientBotChat, Prisma } from '@prisma/client';
import { subMonths } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import {
  PERSON_NAME_LENGTH,
  PHONE_TTL_MONTHS,
} from '../constants/client-bot.constants.js';
import { ClientBotChatWithBot } from '../interfaces/client-bot-chat-with-bot.type.js';
import { OPENED_WHERE, SENDS_NEWS_WHERE } from '../rules/client-bot-state.js';

/** People in the bots. A chat belongs to one bot: another bot of the salon starts from nothing. */
@Injectable()
export class ClientBotChats {
  constructor(private readonly db: DatabaseService) {}

  /** The person wrote or pressed something, so they have not blocked the bot. */
  open(
    botId: string,
    person: { telegramUserId: bigint; name: string },
    now = new Date(),
  ): Promise<ClientBotChatWithBot> {
    const facts = {
      // By characters: half of an emoji is not valid text.
      name: Array.from(person.name).slice(0, PERSON_NAME_LENGTH).join(''),
      blockedAt: null,
      lastMessageAt: now,
    };
    const { telegramUserId } = person;
    return this.db.clientBotChat.upsert({
      where: { botId_telegramUserId: { botId, telegramUserId } },
      create: { botId, telegramUserId, ...facts },
      update: facts,
      include: { bot: true },
    });
  }

  findById(
    id: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<ClientBotChatWithBot | null> {
    return db.clientBotChat.findUnique({
      where: { id },
      include: { bot: true },
    });
  }

  async setBlocked(
    botId: string,
    telegramUserId: bigint,
    blockedAt: Date | null,
  ): Promise<void> {
    await this.db.clientBotChat.updateMany({
      where: { botId, telegramUserId },
      data: { blockedAt },
    });
  }

  async chooseLocation(chatId: string, locationId: string): Promise<void> {
    await this.db.clientBotChat.update({
      where: { id: chatId },
      data: { locationId },
    });
  }

  /** The next text of the person: a name for a draft; null - an ordinary message. */
  async expectName(chatId: string, draftId: string | null): Promise<void> {
    await this.db.clientBotChat.update({
      where: { id: chatId },
      data: { namesDraftId: draftId, asksAdminAt: null },
    });
  }

  /** The next text goes to a person of the salon. */
  async expectQuestion(chatId: string, now: Date): Promise<void> {
    await this.db.clientBotChat.update({
      where: { id: chatId },
      data: { asksAdminAt: now, namesDraftId: null },
    });
  }

  async forgetName(chatId: string): Promise<void> {
    await this.db.clientBotChat.updateMany({
      where: { id: chatId, namesDraftId: { not: null } },
      data: { namesDraftId: null },
    });
  }

  async forgetQuestion(chatId: string): Promise<void> {
    await this.db.clientBotChat.updateMany({
      where: { id: chatId, asksAdminAt: { not: null } },
      data: { asksAdminAt: null },
    });
  }

  /** «Не отвечать этому человеку», null - answer again. False: it is so already. */
  async setMuted(
    chatId: string,
    mutedAt: Date | null,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const { count } = await tx.clientBotChat.updateMany({
      where: { id: chatId, mutedAt: mutedAt ? null : { not: null } },
      data: mutedAt ? { mutedAt, asksAdminAt: null } : { mutedAt },
    });
    return count > 0;
  }

  /** People who have used the bot of the business since then. */
  countActive(brandId: string, since: Date): Promise<number> {
    return this.db.clientBotChat.count({
      where: {
        bot: { brandId, ...OPENED_WHERE },
        lastMessageAt: { gte: since },
      },
    });
  }

  /** Chats of a client in the bot of the business, the last to write first. */
  ofClient(
    brandId: string,
    { id: clientId, phone }: Pick<Client, 'id' | 'phone'>,
  ): Promise<ClientBotChat[]> {
    return this.db.clientBotChat.findMany({
      where: {
        bot: { brandId, ...OPENED_WHERE },
        // A chat tied to another card by hand is not of the client with its phone.
        phone: { OR: [{ clientId }, { clientId: null, phone }] },
      },
      orderBy: { lastMessageAt: 'desc' },
    });
  }

  /** Bookings opened here by one-time links. */
  async openedBookingIds(chatId: string): Promise<string[]> {
    const rows = await this.db.clientBotBookingAccess.findMany({
      where: { chatId },
      select: { bookingId: true },
    });
    return rows.map(({ bookingId }) => bookingId);
  }

  /**
   * Where the news about a visit goes: the chat with the phone of the booking, else the one staff tied to its client,
   * else the one that opened the booking by a link. Of equal ones - the last to write.
   */
  async findForNews(
    brandId: string,
    to: { phone: string | null; clientId: string | null; bookingId?: string },
    db: Prisma.TransactionClient = this.db,
    now = new Date(),
  ): Promise<ClientBotChat | null> {
    const lastUsedAt = { gt: subMonths(now, PHONE_TTL_MONTHS) };
    const ways: Prisma.ClientBotChatWhereInput[] = [];
    if (to.phone) ways.push({ phone: { phone: to.phone, lastUsedAt } });
    if (to.clientId)
      ways.push({ phone: { clientId: to.clientId, lastUsedAt } });
    if (to.bookingId)
      ways.push({ accesses: { some: { bookingId: to.bookingId } } });
    for (const way of ways) {
      const chat = await db.clientBotChat.findFirst({
        where: {
          bot: { brandId, ...SENDS_NEWS_WHERE },
          blockedAt: null,
          ...way,
        },
        orderBy: { lastMessageAt: 'desc' },
      });
      if (chat) return chat;
    }
    return null;
  }
}
