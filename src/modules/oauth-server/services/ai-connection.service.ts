import { Injectable, NotFoundException } from '@nestjs/common';
import { AiConnection, AiConnectionKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { UserService } from '../../user/services/user.service.js';
import { PLATFORM_IDLE_REVOKE_MS } from '../constants/oauth.constants.js';
import { AiConnectionSearchRequestDto } from '../dto/ai-connection-search-request.dto.js';
import { AiConnectionOrderBy } from '../enums/ai-connection-order-by.enum.js';
import { AiConnectionListItem } from '../interfaces/ai-connection-list-item.interface.js';

type ConnectionWithLocations = AiConnection & {
  locations: { locationId: string }[];
};

/** Lists and revoke of AI agent connections; the nightly cleanup is `AiConnectionCleanupService`. */
@Injectable()
export class AiConnectionService {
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
