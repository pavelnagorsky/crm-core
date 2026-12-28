import { Injectable } from '@nestjs/common';
import { ClientVisitsReadService } from '../../bookings/services/read/client-visits-read.service.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { BotGuests } from '../../client-bot-booking/services/bot-guests.service.js';
import { DialogGuest } from '../interfaces/dialog-guest.interface.js';

@Injectable()
export class DialogGuests {
  constructor(
    private readonly guests: BotGuests,
    private readonly visits: ClientVisitsReadService,
  ) {}

  async of(chat: ClientBotChatWithBot, now: Date): Promise<DialogGuest> {
    const { phone, visits } = await this.guests.of(chat, now);
    const [next] = await this.visits.upcoming(visits, 1, now);
    return { phone, bookedAt: next?.startAt ?? null };
  }
}
