import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';

/** When people used the bot of the team, for the platform admin. */
@Injectable()
export class TelegramUsageService {
  constructor(private readonly db: DatabaseService) {}

  /** An entry for each person with a connected Telegram; null when they never wrote to the bot. */
  async lastUse(userIds: string[]): Promise<Map<string, Date | null>> {
    if (!userIds.length) return new Map();
    const links = await this.db.telegramLink.findMany({
      where: { userId: { in: [...new Set(userIds)] } },
      select: { userId: true, lastUsedAt: true },
    });
    return new Map(links.map((link) => [link.userId, link.lastUsedAt]));
  }
}
