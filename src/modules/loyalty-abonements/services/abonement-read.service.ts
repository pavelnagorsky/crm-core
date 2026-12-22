import { HttpStatus, Injectable } from '@nestjs/common';
import {
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  PaymentMethod,
  Prisma,
  ServiceStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { keysetWhere } from '../../../shared/database/pagination/keyset-where.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { DashboardRangeDto } from '../../dashboard/dto/dashboard-range.dto.js';
import { DashboardRangeService } from '../../dashboard/services/dashboard-range.service.js';
import { LOYALTY_ENTRY_INCLUDE } from '../../loyalty-certificates/constants/certificate-row.include.js';
import { PageWindow } from '../../loyalty-certificates/interfaces/certificate-page-window.interface.js';
import { LoyaltyEntryView } from '../../loyalty-certificates/interfaces/loyalty-entry-view.interface.js';
import {
  certificateToday,
  validUntilFrom,
} from '../../loyalty/rules/certificate-validity.rules.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import {
  ABONEMENT_DETAIL_INCLUDE,
  ABONEMENT_ROW_INCLUDE,
} from '../constants/abonement-row.include.js';
import { AbonementDetailRow } from '../interfaces/abonement-detail-row.interface.js';
import { AbonementDetailView } from '../interfaces/abonement-detail-view.interface.js';
import { AbonementFilter } from '../interfaces/abonement-filter.interface.js';
import { AbonementLocationView } from '../interfaces/abonement-location-view.interface.js';
import { AbonementRow } from '../interfaces/abonement-row.interface.js';
import { AbonementRowView } from '../interfaces/abonement-row-view.interface.js';
import { AbonementSummaryView } from '../interfaces/abonement-summary-view.interface.js';
import { freeVisits } from '../rules/abonement-expiring.rules.js';
import {
  NOT_STARTED_WHERE,
  abonementOrderBy,
  abonementWhere,
  frozenWhere,
  needsTimezones,
} from '../rules/abonement-search.rules.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { soldAccount } from '../../loyalty/rules/loyalty-sale.rules.js';

const ZERO = new Prisma.Decimal(0);
const ABONEMENT = LoyaltyAccountType.ABONEMENT;

/** Reads of abonements: the list, the card, the journal, the client card and the summary. */
@Injectable()
export class AbonementReadService {
  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
    private readonly clients: ClientsService,
    private readonly payments: PaymentsFacade,
    private readonly ranges: DashboardRangeService,
  ) {}

  /** One page of the abonements of the brand narrowed by the filter, with their reserve. */
  async search(
    brandId: string,
    filter: AbonementFilter,
    window: PageWindow,
  ): Promise<{
    items: AbonementRow[];
    totalItems: number;
    reserved: Map<string, number>;
    now: Date;
  }> {
    const now = new Date();
    const where = await this.searchWhere(brandId, filter, now);
    const [items, totalItems] = await Promise.all([
      this.db.loyaltyAccount.findMany({
        where,
        orderBy: abonementOrderBy(filter),
        include: ABONEMENT_ROW_INCLUDE,
        skip: (window.page - 1) * window.pageSize,
        take: window.pageSize,
      }),
      this.db.loyaltyAccount.count({ where }),
    ]);
    const { byCounter: reserved } = await this.loyalty.abonementReserve(
      items.map((row) => row.id),
    );
    return { items: items.map(soldAccount), totalItems, reserved, now };
  }

  /**
   * Up to `take` abonements after `after` in the list order and filter, each with the reserve of
   * its page, for the export. `now` stays the same for every page.
   */
  async exportPage(
    brandId: string,
    filter: AbonementFilter,
    now: Date,
    after: AbonementRow | null,
    take: number,
  ): Promise<AbonementRowView[]> {
    const where = await this.searchWhere(brandId, filter, now);
    const orderBy = abonementOrderBy(filter);
    const items = await this.db.loyaltyAccount.findMany({
      where: after
        ? {
            AND: [
              where,
              keysetWhere<Prisma.LoyaltyAccountWhereInput>(orderBy, after),
            ],
          }
        : where,
      orderBy,
      include: ABONEMENT_ROW_INCLUDE,
      take,
    });
    const { byCounter: reserved } = await this.loyalty.abonementReserve(
      items.map((row) => row.id),
    );
    return items.map((row) => ({ row: soldAccount(row), reserved, now }));
  }

  private async searchWhere(
    brandId: string,
    filter: AbonementFilter,
    now: Date,
  ): Promise<Prisma.LoyaltyAccountWhereInput> {
    const timezones = needsTimezones(filter)
      ? await this.activeTimezones(brandId)
      : [];
    return abonementWhere(brandId, filter, now, timezones);
  }

  /** An abonement of the brand; 404 ABONEMENT_NOT_FOUND for an unknown one or another brand's. */
  async findRow(
    brandId: string,
    accountId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<AbonementRow> {
    const row = await db.loyaltyAccount.findFirst({
      where: { id: accountId, brandId, type: ABONEMENT },
      include: ABONEMENT_ROW_INCLUDE,
    });
    if (!row) throw notFound(accountId);
    return soldAccount(row);
  }

  /** The card: live composition, freezes, the sale, bookings holding visits, the refund. */
  async detail(brandId: string, accountId: string): Promise<AbonementDetailView> {
    const found = await this.db.loyaltyAccount.findFirst({
      where: { id: accountId, brandId, type: ABONEMENT },
      include: ABONEMENT_DETAIL_INCLUDE,
    });
    if (!found) throw notFound(accountId);
    const row = soldAccount(found);
    const [locations, methods, reserve, refund] = await Promise.all([
      this.composition(row),
      this.saleMethods([row.orderId]),
      this.loyalty.abonementReserve([row.id]),
      this.db.loyaltyEntry.aggregate({
        where: { accountId, kind: LoyaltyEntryKind.VOID },
        _sum: { refundAmount: true },
      }),
    ]);
    return {
      row,
      reserved: reserve.byCounter,
      now: new Date(),
      locations,
      paymentMethods: methods.get(row.orderId) ?? [],
      upcoming: reserve.held,
      refundAmount: refund._sum.refundAmount,
    };
  }

  /** A page of the journal, newest line first. */
  async entries(
    brandId: string,
    accountId: string,
    window: PageWindow,
  ): Promise<{ items: LoyaltyEntryView[]; totalItems: number }> {
    const account = await this.findRow(brandId, accountId);
    const where: Prisma.LoyaltyEntryWhereInput = { accountId };
    const [rows, totalItems] = await Promise.all([
      this.db.loyaltyEntry.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: LOYALTY_ENTRY_INCLUDE,
        skip: (window.page - 1) * window.pageSize,
        take: window.pageSize,
      }),
      this.db.loyaltyEntry.count({ where }),
    ]);
    const issue = rows.some((row) => row.kind === LoyaltyEntryKind.ISSUE);
    const methods = issue
      ? await this.saleMethods([account.orderId])
      : new Map<string, PaymentMethod[]>();
    return {
      items: rows.map((row) => ({
        row,
        paymentMethods:
          row.kind === LoyaltyEntryKind.ISSUE
            ? (methods.get(account.orderId) ?? [])
            : null,
      })),
      totalItems,
    };
  }

  /**
   * The abonements of a client, all statuses: ACTIVE first by last day (a term not started by
   * its latest possible day), then the rest by sale, newest first. 404 for a client of another brand.
   */
  async forClient(
    brandId: string,
    clientId: string,
  ): Promise<{ items: AbonementRow[]; reserved: Map<string, number>; now: Date }> {
    await this.clients.findInBrand(brandId, clientId);
    const where = { brandId, clientId, type: ABONEMENT };
    const [active, others] = await Promise.all([
      this.db.loyaltyAccount.findMany({
        where: { ...where, status: LoyaltyAccountStatus.ACTIVE },
        include: ABONEMENT_ROW_INCLUDE,
      }),
      this.db.loyaltyAccount.findMany({
        where: { ...where, status: { not: LoyaltyAccountStatus.ACTIVE } },
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
        include: ABONEMENT_ROW_INCLUDE,
      }),
    ]).then((lists) => lists.map((list) => list.map(soldAccount)));
    active.sort((a, b) => {
      const byDay = lastDay(a).localeCompare(lastDay(b));
      return byDay || a.issuedAt.getTime() - b.issuedAt.getTime();
    });
    const items = [...active, ...others];
    const { byCounter: reserved } = await this.loyalty.abonementReserve(
      active.map((row) => row.id),
    );
    return { items, reserved, now: new Date() };
  }

  /**
   * The four cards of the tab, as of now: what is left on ACTIVE abonements (visits and their
   * money), how many are active and not started, how many are frozen today, and the free visits
   * whose last day is by the end of this month in the brand zone. The period of the request is
   * not used; it checks that the brand has one currency and zone.
   */
  async summary(
    brandId: string,
    dto: DashboardRangeDto,
  ): Promise<AbonementSummaryView> {
    const range = await this.ranges.resolveForBrand(brandId, dto);
    const now = new Date();
    const account = { brandId, type: ABONEMENT };
    const active = { ...account, status: LoyaltyAccountStatus.ACTIVE };
    const today = certificateToday(now, range.timezone);
    const monthEnd = TimeUtils.addDaysStr(
      `${TimeUtils.addDaysStr(`${today.slice(0, 7)}-28`, 4).slice(0, 7)}-01`,
      -1,
    );
    const timezones = await this.activeTimezones(brandId);
    const [outstanding, value, notStarted, frozen, expiring] =
      await Promise.all([
        this.db.loyaltyAccount.aggregate({
          where: active,
          _sum: { balance: true },
          _count: { _all: true },
        }),
        this.db.abonementDetails.aggregate({
          where: { account: active },
          _sum: { valueLeft: true },
        }),
        this.db.loyaltyAccount.count({
          where: { ...account, ...NOT_STARTED_WHERE },
        }),
        this.db.loyaltyAccount.count({
          where: { ...account, ...frozenWhere(timezones, now) },
        }),
        this.db.loyaltyAccount.findMany({
          where: {
            ...active,
            validUntil: {
              gte: TimeUtils.dateOnly(today),
              lte: TimeUtils.dateOnly(monthEnd),
            },
          },
          select: {
            id: true,
            clientId: true,
            counters: { select: { id: true, balance: true } },
          },
        }),
      ]);
    const { byCounter: reserved } = await this.loyalty.abonementReserve(
      expiring.map((row) => row.id),
    );
    const clients = new Set<string>();
    let visits = 0;
    for (const row of expiring) {
      const free = freeVisits(row.counters, reserved);
      visits += free;
      if (free > 0 && row.clientId) clients.add(row.clientId);
    }
    return {
      currency: range.currency,
      outstanding: {
        visits: (outstanding._sum.balance ?? ZERO).toNumber(),
        value: value._sum.valueLeft ?? ZERO,
      },
      active: { count: outstanding._count._all, notStarted },
      frozen: { count: frozen },
      expiringThisMonth: { visits, clients: clients.size },
    };
  }

  /** Zones of the ACTIVE abonements of the brand: derived filters count today in each. */
  private async activeTimezones(brandId: string): Promise<string[]> {
    const rows = await this.db.loyaltyAccount.groupBy({
      by: ['timezone'],
      where: {
        brandId,
        type: ABONEMENT,
        status: LoyaltyAccountStatus.ACTIVE,
        timezone: { not: null },
      },
    });
    return rows.flatMap((row) => (row.timezone ? [row.timezone] : []));
  }

  /**
   * Where the abonement works now (docs/loyalty-stage3-api.md, section 1, «Состав»): lines,
   * services and levels of its template not removed before the sale, services ACTIVE, by the
   * location of the service. A line without a counter of this abonement (added to a per-service
   * template after the sale) gives nothing.
   */
  private async composition(
    row: AbonementDetailRow,
  ): Promise<AbonementLocationView[]> {
    if (!row.abonement) return [];
    const covers = {
      OR: [{ removedAt: null }, { removedAt: { gt: row.issuedAt } }],
    };
    const [lines, levels] = await Promise.all([
      this.db.abonementTemplateLine.findMany({
        where: { templateId: row.abonement.templateId, ...covers },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          services: {
            where: {
              ...covers,
              service: { status: ServiceStatus.ACTIVE },
              location: ACTIVE_LOCATION_WHERE,
            },
            select: {
              serviceId: true,
              service: { select: { title: true, sortOrder: true } },
              location: { select: { id: true, name: true, createdAt: true } },
            },
          },
        },
      }),
      this.db.abonementTemplateLevel.findMany({
        where: { templateId: row.abonement.templateId, ...covers },
        select: {
          priceLevel: {
            select: { id: true, name: true, locationId: true, sortOrder: true },
          },
        },
        orderBy: [{ priceLevel: { sortOrder: 'asc' } }],
      }),
    ]);
    const shared = row.counters.length === 1 ? row.counters[0] : null;
    const byLocation = new Map<
      string,
      AbonementLocationView & { createdAt: Date }
    >();
    for (const line of lines) {
      const counter =
        row.counters.find((item) => item.templateLineId === line.id) ?? shared;
      if (!counter) continue;
      for (const item of line.services) {
        const location = byLocation.get(item.location.id) ?? {
          id: item.location.id,
          name: item.location.name,
          createdAt: item.location.createdAt,
          levels: [],
          services: [],
        };
        location.services.push({
          id: item.serviceId,
          title: item.service.title,
          counterId: counter.id,
        });
        byLocation.set(location.id, location);
      }
    }
    for (const { priceLevel } of levels)
      byLocation
        .get(priceLevel.locationId)
        ?.levels.push({ id: priceLevel.id, name: priceLevel.name });
    return [...byLocation.values()]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(({ createdAt: _createdAt, ...location }) => location);
  }

  /** How each sale order was paid: the methods of its active payment. */
  private async saleMethods(
    orderIds: readonly string[],
  ): Promise<Map<string, PaymentMethod[]>> {
    const totals = await this.payments.totalsByOrders(orderIds);
    return new Map(
      [...totals].map(([orderId, order]) => [
        orderId,
        [
          ...new Set(
            (order.payment?.payments ?? []).map((record) => record.method),
          ),
        ],
      ]),
    );
  }
}

function notFound(accountId: string): AppException {
  return new AppException(ErrorCode.ABONEMENT_NOT_FOUND, HttpStatus.NOT_FOUND, {
    accountId,
  });
}

/** The last day of an ACTIVE abonement for ordering: validUntil, or the latest a term not started can end. */
function lastDay(row: AbonementRow): string {
  if (row.validUntil) return TimeUtils.dateOnlyStr(row.validUntil);
  const details = row.abonement;
  if (!details?.startDeadline) return '9999-12-31';
  return validUntilFrom(
    TimeUtils.dateOnlyStr(details.startDeadline),
    details.validityValue,
    details.validityUnit,
  );
}
