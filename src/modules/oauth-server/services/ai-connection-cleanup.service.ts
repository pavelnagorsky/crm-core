import { Injectable, Logger } from '@nestjs/common';
import { AiConnectionKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import {
  AUTHORIZATION_REQUEST_TTL_MS,
  BRAND_IDLE_REVOKE_MS,
  DCR_CLIENT_RETENTION_MS,
  PLATFORM_IDLE_REVOKE_MS,
  REVOKED_CONNECTION_RETENTION_MS,
} from '../constants/oauth.constants.js';
import { AiConnectionService } from './ai-connection.service.js';

/** The nightly cleanup of AI agent connections, authorization requests and registered programs. */
@Injectable()
export class AiConnectionCleanupService {
  private readonly logger = new Logger(AiConnectionCleanupService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly connections: AiConnectionService,
  ) {}

  /**
   * Nightly: idle connections are revoked (90 days without requests, platform ones 30 days, or past their end of
   * life), expired requests deleted, registered programs without connections forgotten after 30 days, revoked
   * connections deleted with their call log after 90 days.
   */
  @ExclusiveCron('0 40 3 * * *', { name: 'oauth-server.cleanup' })
  async cleanup(now = new Date()): Promise<void> {
    const idle = await this.db.aiConnection.findMany({
      where: {
        revokedAt: null,
        OR: [
          this.idleWhere(
            AiConnectionKind.BRAND,
            now.getTime() - BRAND_IDLE_REVOKE_MS,
          ),
          this.idleWhere(
            AiConnectionKind.PLATFORM,
            now.getTime() - PLATFORM_IDLE_REVOKE_MS,
          ),
          { expiresAt: { lte: now } },
        ],
      },
      select: { id: true },
    });
    if (idle.length) {
      const ids = idle.map((row) => row.id);
      await this.db.aiConnection.updateMany({
        where: { id: { in: ids }, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.connections.dropCache(ids);
    }
    const requests = await this.db.oAuthAuthorizationRequest.deleteMany({
      where: {
        expiresAt: {
          lt: new Date(now.getTime() - AUTHORIZATION_REQUEST_TTL_MS),
        },
      },
    });
    const deleted = await this.db.aiConnection.deleteMany({
      where: {
        revokedAt: {
          lt: new Date(now.getTime() - REVOKED_CONNECTION_RETENTION_MS),
        },
      },
    });
    const clients = await this.forgetUnusedClients(now);
    if (idle.length || requests.count || deleted.count || clients)
      this.logger.log(
        `AI connections cleanup: revoked=${idle.length} requests=${requests.count} deleted=${deleted.count} clients=${clients}`,
      );
  }

  private async forgetUnusedClients(now: Date): Promise<number> {
    const old = await this.db.oAuthClient.findMany({
      where: {
        createdAt: { lt: new Date(now.getTime() - DCR_CLIENT_RETENTION_MS) },
      },
      select: { id: true },
    });
    if (!old.length) return 0;
    const used = await this.db.aiConnection.findMany({
      where: { clientId: { in: old.map((row) => row.id) } },
      select: { clientId: true },
      distinct: ['clientId'],
    });
    const usedIds = new Set(used.map((row) => row.clientId));
    const { count } = await this.db.oAuthClient.deleteMany({
      where: {
        id: { in: old.map((row) => row.id).filter((id) => !usedIds.has(id)) },
      },
    });
    return count;
  }

  private idleWhere(
    kind: AiConnectionKind,
    before: number,
  ): Prisma.AiConnectionWhereInput {
    const cutoff = new Date(before);
    return {
      kind,
      OR: [
        { lastUsedAt: { lt: cutoff } },
        { lastUsedAt: null, createdAt: { lt: cutoff } },
      ],
    };
  }
}
