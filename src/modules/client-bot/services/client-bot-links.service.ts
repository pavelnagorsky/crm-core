import { Injectable } from '@nestjs/common';
import { ClientBotLink } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BOOKING_LINK_TTL_MS } from '../constants/client-bot.constants.js';
import { ClientBotLinkTarget } from '../interfaces/client-bot-link-target.interface.js';
import { answersClients } from '../rules/client-bot-state.js';
import { newLinkCode } from '../utils/link-code.js';

/** `t.me/<bot>?start=<code>`: Telegram carries only 64 characters, so what a link opens is kept here. */
@Injectable()
export class ClientBotLinks {
  constructor(private readonly db: DatabaseService) {}

  static botUrl(username: string, code?: string): string {
    return `https://t.me/${username}${code ? `?start=${code}` : ''}`;
  }

  /** The same target keeps its link: a printed QR goes on working. Null: no bot opened to clients. */
  async urlFor(
    brandId: string,
    target: ClientBotLinkTarget,
  ): Promise<string | null> {
    const username = await this.usernameOf(brandId);
    if (!username) return null;
    const facts = {
      locationId: target.locationId ?? null,
      serviceId: target.serviceId ?? null,
      staffId: target.staffId ?? null,
      source: target.source ?? null,
    };
    if (Object.values(facts).every((value) => value === null))
      return ClientBotLinks.botUrl(username);
    const link =
      (await this.db.clientBotLink.findFirst({
        where: { brandId, bookingId: null, ...facts },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await this.db.clientBotLink.create({
        data: { code: newLinkCode(), brandId, ...facts },
      }));
    return ClientBotLinks.botUrl(username, link.code);
  }

  /** Opens one booking for whoever comes first; the caller has checked that the booking is theirs. */
  async bookingUrl(
    booking: { id: string; brandId: string; locationId: string },
    now = new Date(),
  ): Promise<string | null> {
    const username = await this.usernameOf(booking.brandId);
    if (!username) return null;
    const { code } = await this.db.clientBotLink.create({
      data: {
        code: newLinkCode(),
        brandId: booking.brandId,
        locationId: booking.locationId,
        bookingId: booking.id,
        expiresAt: new Date(now.getTime() + BOOKING_LINK_TTL_MS),
      },
    });
    return ClientBotLinks.botUrl(username, code);
  }

  /**
   * What the person came for; null: an unknown, foreign or old link, they get the usual start. A link to a booking gives
   * the chat access to it, once; the same chat may open it again.
   */
  async open(
    code: string,
    chat: { id: string; brandId: string },
    now = new Date(),
  ): Promise<ClientBotLink | null> {
    const link = await this.db.clientBotLink.findFirst({
      where: {
        code,
        brandId: chat.brandId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });
    if (!link?.bookingId) return link;
    const { bookingId } = link;
    return this.db.$transaction(async () => {
      const { count } = await this.db.clientBotLink.updateMany({
        where: {
          code,
          OR: [{ usedByChatId: null }, { usedByChatId: chat.id }],
        },
        data: { usedByChatId: chat.id },
      });
      if (!count) return null;
      await this.db.clientBotBookingAccess.createMany({
        data: [{ chatId: chat.id, bookingId }],
        skipDuplicates: true,
      });
      return link;
    });
  }

  async deleteExpired(now = new Date()): Promise<number> {
    const { count } = await this.db.clientBotLink.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    return count;
  }

  private async usernameOf(brandId: string): Promise<string | null> {
    const bots = await this.db.clientBot.findMany({
      where: { brandId, status: 'ACTIVE' },
    });
    return bots.find(answersClients)?.username ?? null;
  }
}
