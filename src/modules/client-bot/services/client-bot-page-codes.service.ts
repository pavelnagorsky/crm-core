import { Injectable } from '@nestjs/common';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import {
  PAGE_CODE_REUSE_MS,
  PAGE_CODE_TTL_MS,
} from '../constants/client-bot.constants.js';
import { newLinkCode } from '../utils/link-code.js';
import { ClientBotPhones } from './client-bot-phones.service.js';

/**
 * The booking page opened from a chat without a phone carries a code, so the booking made there comes back to the chat. A
 * chat with a phone needs none: the booking finds it by the number.
 */
@Injectable()
export class ClientBotPageCodes {
  constructor(
    private readonly db: DatabaseService,
    private readonly phones: ClientBotPhones,
  ) {}

  /** Buttons of one evening share a code. */
  async codeFor(chatId: string, now = new Date()): Promise<string | null> {
    if (await this.phones.guestOf(chatId, now)) return null;
    const fresh = await this.db.clientBotPageCode.findFirst({
      where: {
        chatId,
        usedAt: null,
        expiresAt: { gt: new Date(now.getTime() + PAGE_CODE_REUSE_MS) },
      },
      select: { code: true },
    });
    if (fresh) return fresh.code;
    const { code } = await this.db.clientBotPageCode.create({
      data: {
        code: newLinkCode(),
        chatId,
        expiresAt: new Date(now.getTime() + PAGE_CODE_TTL_MS),
      },
    });
    return code;
  }

  /** In the transaction of the booking. A foreign, old or used code does nothing: the booking is made all the same. */
  async redeem(
    code: string,
    booking: { id: string; brandId: string },
    now = new Date(),
  ): Promise<void> {
    requireTransaction();
    const [used] = await this.db.clientBotPageCode.updateManyAndReturn({
      where: {
        code,
        usedAt: null,
        expiresAt: { gt: now },
        chat: { bot: { brandId: booking.brandId } },
      },
      data: { usedAt: now },
      select: { chatId: true },
    });
    if (used)
      await this.db.clientBotBookingAccess.create({
        data: { chatId: used.chatId, bookingId: booking.id },
      });
  }

  async deleteExpired(now = new Date()): Promise<number> {
    const { count } = await this.db.clientBotPageCode.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    return count;
  }
}
