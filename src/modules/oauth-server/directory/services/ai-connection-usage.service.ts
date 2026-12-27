import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';

/** When people's AI programs asked the cabinet, for the platform admin. */
@Injectable()
export class AiConnectionUsageService {
  constructor(private readonly db: DatabaseService) {}

  /** An entry for each person with a working connection; null when no program made a request. */
  async lastUse(
    userIds: string[],
    now = new Date(),
  ): Promise<Map<string, Date | null>> {
    if (!userIds.length) return new Map();
    const rows = await this.db.aiConnection.groupBy({
      by: ['userId'],
      where: {
        userId: { in: [...new Set(userIds)] },
        revokedAt: null,
        refreshExpiresAt: { gt: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      _max: { lastUsedAt: true },
    });
    return new Map(rows.map((row) => [row.userId, row._max.lastUsedAt]));
  }
}
