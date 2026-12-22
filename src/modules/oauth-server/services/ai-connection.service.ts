import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AiConnection, AiConnectionKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { UserService } from '../../user/services/user.service.js';
import {
  AUTHORIZATION_REQUEST_TTL_MS,
  BRAND_IDLE_REVOKE_MS,
  DCR_CLIENT_RETENTION_MS,
  PLATFORM_IDLE_REVOKE_MS,
  REVOKED_CONNECTION_RETENTION_MS,
} from '../constants/oauth.constants.js';
import { AiConnectionSearchRequestDto } from '../dto/ai-connection-search-request.dto.js';
import { AiConnectionOrderBy } from '../enums/ai-connection-order-by.enum.js';
import { AiConnectionListItem } from '../interfaces/ai-connection-list-item.interface.js';

type ConnectionWithLocations = AiConnection & {
  locations: { locationId: string }[];
};

/** Lists, revoke and the nightly cleanup of AI agent connections. */
@Injectable()
export class AiConnectionService {
  private readonly logger = new Logger(AiConnectionService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly cache: AppCacheService,
    private readonly users: UserService,
    private readonly locations: LocationService,
  ) {}

  /** Working connections of the brand: of one person, or of everyone when `userId` is null. */
  async listForBrand(
    brandId: string,
    userId: string | null,
    page: AiConnectionSearchRequestDto,
    now = new Date(),
  ): Promise<{ items: AiConnectionListItem[]; totalItems: number }> {
    const where: Prisma.AiConnectionWhereInput = {
      ...this.workingWhere(now),
      kind: AiConnectionKind.BRAND,
      brandId,
      ...(userId ? { userId } : {}),
    };
    const [rows, totalItems, brandLocations] = await Promise.all([
      this.page(where, page),
      this.db.aiConnection.count({ where }),
      this.locations.listByBrand(brandId),
    ]);
    const activeIds = new Set(brandLocations.map((location) => location.id));
    return {
      items: await this.withNames(rows, (row) =>
        [...activeIds].every((id) =>
          row.locations.some((link) => link.locationId === id),
        ),
      ),
      totalItems,
    };
  }

  /** Working connections of platform admins. */
  async listPlatform(
    page: AiConnectionSearchRequestDto,
    now = new Date(),
  ): Promise<{ items: AiConnectionListItem[]; totalItems: number }> {
    const where: Prisma.AiConnectionWhereInput = {
      ...this.workingWhere(now),
      kind: AiConnectionKind.PLATFORM,
    };
    const [rows, totalItems] = await Promise.all([
      this.page(where, page),
      this.db.aiConnection.count({ where }),
    ]);
    return { items: await this.withNames(rows, () => false), totalItems };
  }

  /** A brand connection; of one person when `userId` is given. 404 when there is no such working connection. */
  async revokeInBrand(
    brandId: string,
    id: string,
    userId: string | null,
    now = new Date(),
  ): Promise<void> {
    const { count } = await this.db.aiConnection.updateMany({
      where: {
        id,
        brandId,
        kind: AiConnectionKind.BRAND,
        revokedAt: null,
        ...(userId ? { userId } : {}),
      },
      data: { revokedAt: now },
    });
    if (!count) throw new NotFoundException('AI connection not found');
    await this.dropCache([id]);
  }

  /** Any connection, from the admin page. */
  async revokeAny(id: string, now = new Date()): Promise<void> {
    const { count } = await this.db.aiConnection.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (!count) throw new NotFoundException('AI connection not found');
    await this.dropCache([id]);
  }

  /** A replayed code or a stolen refresh token: the connection stops at once. */
  async revoke(id: string, now = new Date()): Promise<void> {
    await this.db.aiConnection.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.dropCache([id]);
  }

  async dropCache(ids: readonly string[]): Promise<void> {
    await Promise.all(
      ids.map((id) => this.cache.invalidate(CacheDependency.aiConnection(id))),
    );
  }

  /** Brands with at least one working connection, for the admin statistics. */
  async countBrandsWithLiveConnection(now = new Date()): Promise<number> {
    const rows = await this.db.aiConnection.groupBy({
      by: ['brandId'],
      where: {
        ...this.workingWhere(now),
        kind: AiConnectionKind.BRAND,
        brandId: { not: null },
      },
    });
    return rows.length;
  }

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
      await this.dropCache(ids);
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

  private workingWhere(now: Date): Prisma.AiConnectionWhereInput {
    return {
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    };
  }

  private page(
    where: Prisma.AiConnectionWhereInput,
    page: AiConnectionSearchRequestDto,
  ): Promise<ConnectionWithLocations[]> {
    const direction =
      page.orderDirection === OrderDirection.ASC ? 'asc' : 'desc';
    const orderBy: Prisma.AiConnectionOrderByWithRelationInput[] =
      page.orderBy === AiConnectionOrderBy.LAST_USED_AT
        ? [{ lastUsedAt: { sort: direction, nulls: 'last' } }, { id: 'asc' }]
        : [{ createdAt: direction }, { id: 'asc' }];
    return this.db.aiConnection.findMany({
      where,
      orderBy,
      skip: (page.page - 1) * page.pageSize,
      take: page.pageSize,
      include: { locations: { select: { locationId: true } } },
    });
  }

  private async withNames(
    rows: ConnectionWithLocations[],
    coversAll: (row: ConnectionWithLocations) => boolean,
  ): Promise<AiConnectionListItem[]> {
    const [people, locationNames] = await Promise.all([
      this.users.findAccessParticipants(rows.map((row) => row.userId)),
      this.locations.findNames(
        rows.flatMap((row) => row.locations.map((link) => link.locationId)),
      ),
    ]);
    const byId = new Map(people.map((person) => [person.id, person]));
    return rows.map(({ locations, ...connection }) => {
      const person = byId.get(connection.userId);
      return {
        connection,
        user: {
          id: connection.userId,
          name: [person?.firstName, person?.lastName].filter(Boolean).join(' '),
          email: person?.email ?? null,
        },
        locations: locations
          .map((link) => ({
            id: link.locationId,
            name: locationNames.get(link.locationId) ?? '',
          }))
          .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
        allLocations:
          locations.length > 0 && coversAll({ ...connection, locations }),
        disconnectsAt: this.disconnectsAt(connection),
      };
    });
  }

  /** When the nightly cleanup stops a platform connection: 30 days after its last request, at most its end of life. */
  private disconnectsAt(connection: AiConnection): Date | null {
    if (connection.kind !== AiConnectionKind.PLATFORM) return null;
    const idle = new Date(
      (connection.lastUsedAt ?? connection.createdAt).getTime() +
        PLATFORM_IDLE_REVOKE_MS,
    );
    return connection.expiresAt && connection.expiresAt < idle
      ? connection.expiresAt
      : idle;
  }
}
