import { Injectable } from '@nestjs/common';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotPhones } from '../../client-bot/services/client-bot-phones.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { BotGuest } from '../interfaces/bot-guest.interface.js';

/** Who a person of a chat is to the salon. */
@Injectable()
export class BotGuests {
  constructor(
    private readonly chats: ClientBotChats,
    private readonly phones: ClientBotPhones,
    private readonly clients: ClientsService,
  ) {}

  async of(
    { id: chatId, bot: { brandId } }: ClientBotChatWithBot,
    now = new Date(),
  ): Promise<BotGuest> {
    const [shared, bookingIds] = await Promise.all([
      this.phones.guestOf(chatId, undefined, now),
      this.chats.openedBookingIds(chatId),
    ]);
    const byPhone =
      shared &&
      (await this.clients.findByPhoneForBooking(brandId, shared.phone));
    const linked =
      shared?.clientId &&
      (await this.clients.findForBooking(brandId, shared.clientId));
    const client = linked || byPhone || null;
    return {
      phone: shared?.phone ?? null,
      client,
      isLinked: !!linked,
      // Either card: a link must not open the door the phone has closed.
      isBanned: !!(byPhone?.bannedAt || (linked && linked.bannedAt)),
      visits: { brandId, clientId: client?.id ?? null, bookingIds },
    };
  }
}
