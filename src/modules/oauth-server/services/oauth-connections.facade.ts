import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { AccessService } from '../../access/services/access.service.js';
import { UserService } from '../../user/services/user.service.js';
import { AI_CONNECTION_CACHE } from '../cache/ai-connection.cache.js';
import { LAST_USED_WRITE_INTERVAL_MS } from '../constants/oauth.constants.js';
import { ActiveConnection } from '../interfaces/active-connection.interface.js';
import { isConnectionLive } from '../utils/is-connection-live.js';
import { AiConnectionService } from './ai-connection.service.js';

/** What the MCP channel needs from the OAuth server: the only export of the module. */
@Injectable()
export class OAuthConnectionsFacade {
  constructor(
    private readonly db: DatabaseService,
    private readonly cache: AppCacheService,
    private readonly access: AccessService,
    private readonly users: UserService,
    private readonly connections: AiConnectionService,
  ) {}

  /**
   * The working connection of an access token, or null: revoked, past its end of life, its person deleted or their
   * sessions revoked after it was made (password reset). The person's rights are not checked here: the caller narrows
   * their live access.
   */
  async resolveActive(
    connectionId: string,
    now = new Date(),
  ): Promise<ActiveConnection | null> {
    const connection = await this.cache.getOrLoad(
      AI_CONNECTION_CACHE,
      { id: connectionId },
      () => this.load(connectionId),
    );
    if (!connection) return null;
    const access = await this.access.userAccess(connection.userId);
    return isConnectionLive(connection, access, now) ? connection : null;
  }

  /** «Последний запрос»: written at most once in 10 minutes per connection. */
  async touch(connection: ActiveConnection, now = new Date()): Promise<void> {
    const threshold = new Date(now.getTime() - LAST_USED_WRITE_INTERVAL_MS);
    if (connection.lastUsedAt && connection.lastUsedAt > threshold) return;
    const { count } = await this.db.aiConnection.updateMany({
      where: {
        id: connection.id,
        OR: [{ lastUsedAt: null }, { lastUsedAt: { lte: threshold } }],
      },
      data: { lastUsedAt: now },
    });
    if (count) await this.connections.dropCache([connection.id]);
  }

  countBrandsWithLiveConnection(now = new Date()): Promise<number> {
    return this.connections.countBrandsWithLiveConnection(now);
  }

  private async load(id: string): Promise<ActiveConnection | null> {
    const row = await this.db.aiConnection.findUnique({
      where: { id },
      include: { locations: { select: { locationId: true } } },
    });
    if (!row) return null;
    const [person] = await this.users.findAccessParticipants([row.userId]);
    return {
      id: row.id,
      userId: row.userId,
      userFirstName: person?.firstName ?? null,
      userLastName: person?.lastName ?? null,
      kind: row.kind,
      brandId: row.brandId,
      level: row.level,
      clientName: row.clientName,
      locationIds: row.locations.map((link) => link.locationId),
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
    };
  }
}
