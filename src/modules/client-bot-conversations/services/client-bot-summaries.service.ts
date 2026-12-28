import { Injectable } from '@nestjs/common';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { BookingsAggregatesService } from '../../bookings/aggregates/services/bookings-aggregates.service.js';
import { OPENED_WHERE } from '../../client-bot/rules/client-bot-state.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { CONVERSATION_RETENTION_DAYS } from '../constants/conversation.constants.js';
import { ClientBotSummary } from '../interfaces/client-bot-summary.interface.js';

/** «Итог за месяц» on the page of the bot. */
@Injectable()
export class ClientBotSummaries {
  constructor(
    private readonly db: DatabaseService,
    private readonly chats: ClientBotChats,
    private readonly bookings: BookingsAggregatesService,
  ) {}

  /** Talks are kept no longer than this, so the period is not a calendar month. */
  async of(brandId: string, now = new Date()): Promise<ClientBotSummary> {
    const since = subDays(now, CONVERSATION_RETENTION_DAYS);
    const [people, bookings, staffTalks] = await Promise.all([
      this.chats.countActive(brandId, since),
      this.bookings.countCreatedInBot(brandId, since),
      this.db.clientBotConversation.count({
        where: {
          createdAt: { gte: since },
          chat: { bot: { brandId, ...OPENED_WHERE } },
        },
      }),
    ]);
    return { since, people, bookings, staffTalks };
  }
}
