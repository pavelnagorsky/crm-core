import { HttpStatus, Injectable } from '@nestjs/common';
import { ClientBotPhone } from '@prisma/client';
import { subMonths } from 'date-fns';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { canonicalPhone } from '../../../shared/phone/canonical-phone.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PHONE_TTL_MONTHS } from '../constants/client-bot.constants.js';
import { ClientBotGuest } from '../interfaces/client-bot-guest.interface.js';

/**
 * Phones Telegram confirmed: a person can share only the number of their own account. One chat has one phone and a phone
 * stands for one chat of a bot; the client card tied by staff goes away together with the phone.
 */
@Injectable()
export class ClientBotPhones {
  constructor(private readonly db: DatabaseService) {}

  /** The number moves here from another chat of the bot: whoever shares it now has it. */
  async confirm(
    chat: { id: string; botId: string },
    raw: string,
    now = new Date(),
  ): Promise<ClientBotPhone> {
    const phone = canonicalPhone(raw);
    if (!phone)
      throw new AppException(
        ErrorCode.CLIENT_BOT_PHONE_INVALID,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    return this.db.$transaction(
      async () => {
        await AdvisoryLock.xact('client-bot-phone', chat.botId, phone);
        const own = await this.db.clientBotPhone.findUnique({
          where: { chatId: chat.id },
        });
        if (own?.phone === phone)
          return this.db.clientBotPhone.update({
            where: { id: own.id },
            data: { confirmedAt: now, lastUsedAt: now },
          });
        await this.db.clientBotPhone.deleteMany({
          where: {
            OR: [{ chatId: chat.id }, { botId: chat.botId, phone }],
          },
        });
        return this.db.clientBotPhone.create({
          data: {
            botId: chat.botId,
            chatId: chat.id,
            phone,
            confirmedAt: now,
            lastUsedAt: now,
          },
        });
      },
      { retryLabel: 'client-bot.confirm-phone' },
    );
  }

  /** Null: not shared, or nobody has used it for a year. */
  async guestOf(
    chatId: string,
    now = new Date(),
  ): Promise<ClientBotGuest | null> {
    const found = await this.db.clientBotPhone.findFirst({
      where: {
        chatId,
        lastUsedAt: { gt: subMonths(now, PHONE_TTL_MONTHS) },
      },
      select: { phone: true, clientId: true },
    });
    return found;
  }

  /** The person has booked with it. */
  async touch(chatId: string, now = new Date()): Promise<void> {
    requireTransaction();
    await this.db.clientBotPhone.updateMany({
      where: { chatId },
      data: { lastUsedAt: now },
    });
  }

  /** «Привязать к клиенту», null - «Снять привязку». False: the chat has no confirmed phone. */
  async linkClient(
    chatId: string,
    clientId: string | null,
    userId: string,
  ): Promise<boolean> {
    requireTransaction();
    const { count } = await this.db.clientBotPhone.updateMany({
      where: { chatId },
      data: { clientId, linkedById: clientId ? userId : null },
    });
    return count > 0;
  }

  /** «Забыть мой номер»: also the bookings opened by links and those still to come from the page. */
  async forget(chatId: string): Promise<void> {
    await this.db.$transaction([
      this.db.clientBotPhone.deleteMany({ where: { chatId } }),
      this.db.clientBotBookingAccess.deleteMany({ where: { chatId } }),
      this.db.clientBotPageCode.deleteMany({ where: { chatId } }),
    ]);
  }

  async deleteUnused(now = new Date()): Promise<number> {
    const { count } = await this.db.clientBotPhone.deleteMany({
      where: { lastUsedAt: { lt: subMonths(now, PHONE_TTL_MONTHS) } },
    });
    return count;
  }
}
