import { Injectable } from '@nestjs/common';
import { ClientBot, ClientBotStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientBotAccess } from '../interfaces/client-bot-access.interface.js';
import { ClientBotTokens } from './client-bot-tokens.service.js';

/** Tokens for the process, which keeps none. */
@Injectable()
export class ClientBotAccesses {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: ClientBotTokens,
  ) {}

  /** Null: unknown, or replaced and past its last words. */
  async find(botId: string): Promise<ClientBotAccess | null> {
    const bot = await this.db.clientBot.findFirst({
      where: { id: botId, status: { not: ClientBotStatus.REPLACED } },
    });
    return bot && this.of(bot);
  }

  async list(): Promise<ClientBotAccess[]> {
    const bots = await this.db.clientBot.findMany({
      where: { status: { not: ClientBotStatus.REPLACED } },
    });
    return bots.map((bot) => this.of(bot));
  }

  of(bot: ClientBot): ClientBotAccess {
    return {
      id: bot.id,
      telegramBotId: Number(bot.telegramBotId),
      token: this.tokens.open(bot),
    };
  }
}
