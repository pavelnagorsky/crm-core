import { Injectable } from '@nestjs/common';
import { PlatformRequest, PlatformRequestStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { stableOrderBy } from '../../../shared/database/pagination/stable-order-by.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { phoneSearchNeedles } from '../../../shared/utils/search-text.js';
import { BrandDirectoryService } from '../../brand/directory/services/brand-directory.service.js';
import { PlatformNotesFacade } from '../../platform-notes/services/platform-notes.facade.js';
import { UserDirectoryService } from '../../user/directory/services/user-directory.service.js';
import { PlatformRequestOrderBy } from '../enums/platform-request-order-by.enum.js';
import { RequestFilter } from '../interfaces/request-filter.interface.js';
import { RequestListItem } from '../interfaces/request-list-item.interface.js';

/** «Обращения»: every channel in one list. */
@Injectable()
export class RequestListService {
  constructor(
    private readonly db: DatabaseService,
    private readonly users: UserDirectoryService,
    private readonly brands: BrandDirectoryService,
    private readonly notes: PlatformNotesFacade,
  ) {}

  async search(
    filter: RequestFilter & { status?: PlatformRequestStatus },
    page: number,
    pageSize: number,
    orderBy = PlatformRequestOrderBy.CREATED_AT,
    direction = OrderDirection.DESC,
  ): Promise<PaginatedResult<RequestListItem>> {
    const where = {
      ...(await this.where(filter)),
      status: filter.status,
    } satisfies Prisma.PlatformRequestWhereInput;
    const [requests, totalItems] = await Promise.all([
      this.db.platformRequest.findMany({
        where,
        orderBy: stableOrderBy<Prisma.PlatformRequestOrderByWithRelationInput>(
          orderBy === PlatformRequestOrderBy.WAITING_SINCE
            ? { waitingSince: { sort: direction, nulls: 'last' } }
            : { createdAt: direction },
          direction,
        ),
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.platformRequest.count({ where }),
    ]);
    return { items: await this.withLinks(requests), totalItems };
  }

  /** The numbers of the tabs: every filter except the status. */
  async counts(
    filter: RequestFilter,
  ): Promise<Map<PlatformRequestStatus, number>> {
    const rows = await this.db.platformRequest.groupBy({
      by: ['status'],
      where: await this.where(filter),
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.status, row._count._all]));
  }

  /** Names of the people and businesses, and how many files came with each request. */
  async withLinks(requests: PlatformRequest[]): Promise<RequestListItem[]> {
    if (!requests.length) return [];
    const [users, brands, files] = await Promise.all([
      this.users.contacts(requests.flatMap(({ userId }) => userId ?? [])),
      this.brands.findMany(requests.flatMap(({ brandId }) => brandId ?? [])),
      this.db.platformRequestAttachment.groupBy({
        by: ['requestId'],
        where: { requestId: { in: requests.map(({ id }) => id) } },
        _count: { _all: true },
      }),
    ]);
    const userById = new Map(users.map((user) => [user.id, user]));
    const brandById = new Map(brands.map((brand) => [brand.id, brand]));
    const filesById = new Map(
      files.map((row) => [row.requestId, row._count._all]),
    );
    return requests.map((request) => {
      const user = userById.get(request.userId ?? '');
      const brand = brandById.get(request.brandId ?? '');
      return {
        request,
        user: user ? { id: user.id, name: user.name } : null,
        business: brand ? { id: brand.id, name: brand.name } : null,
        attachments: filesById.get(request.id) ?? 0,
      };
    });
  }

  private async where(
    filter: RequestFilter,
  ): Promise<Prisma.PlatformRequestWhereInput> {
    return {
      channel: filter.channel?.length ? { in: filter.channel } : undefined,
      createdAt:
        filter.from || filter.to
          ? {
              gte: filter.from ? new Date(filter.from) : undefined,
              lte: filter.to ? new Date(filter.to) : undefined,
            }
          : undefined,
      brandId: filter.brandId,
      userId: filter.userId,
      OR: await this.textConditions(filter.search?.trim()),
    };
  }

  /** The request itself, the later messages, the person, the business and the notes. */
  private async textConditions(
    text: string | undefined,
  ): Promise<Prisma.PlatformRequestWhereInput[] | undefined> {
    if (!text) return undefined;
    const [userIds, brandIds, noted] = await Promise.all([
      this.users.findIdsByContact(text),
      this.brands.search(text),
      this.notes.findRequestIds(text),
    ]);
    const contains = {
      contains: text,
      mode: Prisma.QueryMode.insensitive,
    } satisfies Prisma.StringFilter;
    return [
      { name: contains },
      { company: contains },
      { email: contains },
      { message: contains },
      { messages: { some: { text: contains } } },
      ...phoneSearchNeedles(text).map((digits) => ({
        phone: { contains: digits },
      })),
      { userId: { in: userIds } },
      { brandId: { in: brandIds } },
      { id: { in: noted } },
    ];
  }
}
