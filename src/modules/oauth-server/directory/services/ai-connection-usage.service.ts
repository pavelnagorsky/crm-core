import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';

/** When people's AI programs asked the cabinet, for the platform admin. */
@Injectable()
export class AiConnectionUsageService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * An entry for each person who ever connected a program, stopped connections included; null when no program made a
   * request.
   */
  async lastUse(userIds: string[]): Promise<Map<string, Date | null>> {
    if (!userIds.length) return new Map();
    const rows = await this.db.aiConnection.groupBy({
      by: ['userId'],
      where: { userId: { in: [...new Set(userIds)] } },
      _max: { lastUsedAt: true },
    });
    return new Map(rows.map((row) => [row.userId, row._max.lastUsedAt]));
  }
}
