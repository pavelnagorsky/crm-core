import { HttpStatus, Injectable } from '@nestjs/common';
import {
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { keysetWhere } from '../../../shared/database/pagination/keyset-where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { DashboardRangeDto } from '../../dashboard/dto/dashboard-range.dto.js';
import { DashboardRangeService } from '../../dashboard/services/dashboard-range.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { soldAccount } from '../../loyalty/rules/loyalty-sale.rules.js';
import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import {
  CERTIFICATE_DETAIL_INCLUDE,
  CERTIFICATE_ROW_INCLUDE,
  LOYALTY_ENTRY_INCLUDE,
} from '../constants/certificate-row.include.js';
import { CertificateStatusFilter } from '../enums/certificate-status-filter.enum.js';
import { CertificateDetailRow } from '../interfaces/certificate-detail-row.interface.js';
import { CertificateDetailView } from '../interfaces/certificate-detail-view.interface.js';
import { CertificateFilter } from '../interfaces/certificate-filter.interface.js';
import { CertificateRow } from '../interfaces/certificate-row.interface.js';
import {
  CertificateSummaryTotal,
  CertificateSummaryView,
} from '../interfaces/certificate-summary-view.interface.js';
import { LoyaltyEntryView } from '../interfaces/loyalty-entry-view.interface.js';
import { certificateOrderBy, certificateWhere } from '../rules/certificate-search.rules.js';
import { PageWindow } from '../interfaces/certificate-page-window.interface.js';

const ZERO = new Prisma.Decimal(0);

/** Reads of certificates: the list, the card, the journal, the client card and the summary. */
@Injectable()
export class CertificateReadService {
  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
    private readonly locations: LocationService,
    private readonly brands: BrandService,
    private readonly clients: ClientsService,
    private readonly payments: PaymentsFacade,
    private readonly ranges: DashboardRangeService,
  ) {}

  /** One page of the certificates of the brand narrowed by the filter. */
  async search(
    brandId: string,
    filter: CertificateFilter,
    window: PageWindow,
  ): Promise<{ items: CertificateRow[]; totalItems: number; now: Date }> {
    const now = new Date();
    const where = await this.searchWhere(brandId, filter, now);
    const [items, totalItems] = await Promise.all([
      this.db.loyaltyAccount.findMany({
        where,
        orderBy: certificateOrderBy(filter),
        include: CERTIFICATE_ROW_INCLUDE,
        skip: (window.page - 1) * window.pageSize,
        take: window.pageSize,
      }),
      this.db.loyaltyAccount.count({ where }),
    ]);
    return { items: items.map(soldAccount), totalItems, now };
  }

  /**
   * Up to `take` certificates after `after` in the list order and filter, for the export. `now`
   * stays the same for every page.
   */
  async exportPage(
    brandId: string,
    filter: CertificateFilter,
    now: Date,
    after: CertificateRow | null,
    take: number,
  ): Promise<CertificateRow[]> {
    const where = await this.searchWhere(brandId, filter, now);
    const orderBy = certificateOrderBy(filter);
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
      include: CERTIFICATE_ROW_INCLUDE,
      take,
    });
    return items.map(soldAccount);
  }

  private async searchWhere(
    brandId: string,
    filter: CertificateFilter,
    now: Date,
  ): Promise<Prisma.LoyaltyAccountWhereInput> {
    const timezones =
      filter.status === CertificateStatusFilter.EXPIRING
        ? await this.activeTimezones(brandId)
        : [];
    return certificateWhere(brandId, filter, now, timezones);
  }

  /** A certificate of the brand; 404 CERTIFICATE_NOT_FOUND for an unknown one or another brand's. */
  async findRow(
    brandId: string,
    accountId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<CertificateRow> {
    const row = await db.loyaltyAccount.findFirst({
      where: { id: accountId, brandId, type: LoyaltyAccountType.CERTIFICATE },
      include: CERTIFICATE_ROW_INCLUDE,
    });
    if (!row)
      throw new AppException(
        ErrorCode.CERTIFICATE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        { accountId },
      );
    return soldAccount(row);
  }

  /** The card of a certificate with its locations, issuer and how the sale was paid. */
  async detail(
    brandId: string,
    accountId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<CertificateDetailView> {
    const found = await db.loyaltyAccount.findFirst({
      where: { id: accountId, brandId, type: LoyaltyAccountType.CERTIFICATE },
      include: CERTIFICATE_DETAIL_INCLUDE,
    });
    if (!found)
      throw new AppException(
        ErrorCode.CERTIFICATE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        { accountId },
      );
    const row = soldAccount(found);
    const [locations, brand, methods] = await Promise.all([
      this.validLocations(row),
      this.brands.findById(brandId),
      this.saleMethods([row.orderId]),
    ]);
    return {
      row,
      now: new Date(),
      publicUrl: this.loyalty.publicUrl(row.publicToken ?? ''),
      locations,
      paymentMethods: methods.get(row.orderId) ?? [],
      issuer: {
        brandName: brand.name,
        logo: brand.logoFile,
        legalName: brand.legalName,
        taxId: brand.taxId,
        legalAddress: brand.legalAddress,
      },
    };
  }

  /** A page of the journal, newest line first. */
  async entries(
    brandId: string,
    accountId: string,
    window: PageWindow,
  ): Promise<{ items: LoyaltyEntryView[]; totalItems: number }> {
    await this.findRow(brandId, accountId);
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
    const methods = await this.saleMethods(
      rows.flatMap((row) =>
        row.kind === LoyaltyEntryKind.ISSUE && row.orderId ? [row.orderId] : [],
      ),
    );
    return {
      items: rows.map((row) => ({
        row,
        paymentMethods:
          row.kind === LoyaltyEntryKind.ISSUE && row.orderId
            ? (methods.get(row.orderId) ?? [])
            : null,
      })),
      totalItems,
    };
  }

  /**
   * The certificates linked to a client, all statuses: ACTIVE first by last day, then the rest
   * by sale, newest first. 404 for a client of another brand.
   */
  async forClient(
    brandId: string,
    clientId: string,
  ): Promise<{ items: CertificateRow[]; now: Date }> {
    await this.clients.findInBrand(brandId, clientId);
    const where = { brandId, clientId, type: LoyaltyAccountType.CERTIFICATE };
    const [active, others] = await Promise.all([
      this.db.loyaltyAccount.findMany({
        where: { ...where, status: LoyaltyAccountStatus.ACTIVE },
        orderBy: [{ validUntil: 'asc' }, { id: 'asc' }],
        include: CERTIFICATE_ROW_INCLUDE,
      }),
      this.db.loyaltyAccount.findMany({
        where: { ...where, status: { not: LoyaltyAccountStatus.ACTIVE } },
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
        include: CERTIFICATE_ROW_INCLUDE,
      }),
    ]);
    return { items: [...active, ...others].map(soldAccount), now: new Date() };
  }

  /**
   * The four cards of the tab: the balance now, and the period's sales (with the money paid back at
   * voids), redemptions and expiries.
   */
  async summary(
    brandId: string,
    dto: DashboardRangeDto,
  ): Promise<CertificateSummaryView> {
    const range = await this.ranges.resolveForBrand(brandId, dto);
    const account = { brandId, type: LoyaltyAccountType.CERTIFICATE };
    const inPeriod = { gte: range.from, lt: range.to };
    const notVoidedSale = { ...account, order: { status: { not: OrderStatus.VOIDED } } };
    const [outstanding, sold, refunded, movements] = await Promise.all([
      this.db.loyaltyAccount.aggregate({
        where: {
          ...account,
          status: LoyaltyAccountStatus.ACTIVE,
          balance: { gt: 0 },
        },
        _sum: { balance: true },
        _count: { _all: true },
      }),
      this.db.loyaltyEntry.aggregate({
        where: {
          kind: LoyaltyEntryKind.ISSUE,
          occurredAt: inPeriod,
          account: notVoidedSale,
        },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      this.db.loyaltyEntry.aggregate({
        where: {
          kind: LoyaltyEntryKind.VOID,
          occurredAt: inPeriod,
          refundAmount: { not: null },
          account: notVoidedSale,
        },
        _sum: { refundAmount: true },
        _count: { _all: true },
      }),
      this.db.loyaltyEntry.groupBy({
        by: ['kind'],
        where: {
          kind: {
            in: [
              LoyaltyEntryKind.REDEEM,
              LoyaltyEntryKind.REDEEM_REVERSAL,
              LoyaltyEntryKind.REFUND,
              LoyaltyEntryKind.EXPIRE,
            ],
          },
          occurredAt: inPeriod,
          account,
        },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);
    const byKind = new Map(movements.map((row) => [row.kind, row]));
    const sum = (kind: LoyaltyEntryKind) => byKind.get(kind)?._sum.amount ?? ZERO;
    const count = (kind: LoyaltyEntryKind) => byKind.get(kind)?._count._all ?? 0;
    const redeemed: CertificateSummaryTotal = {
      // REDEEM is negative, the reversal and the refund give back: what stays spent.
      amount: sum(LoyaltyEntryKind.REDEEM)
        .plus(sum(LoyaltyEntryKind.REDEEM_REVERSAL))
        .plus(sum(LoyaltyEntryKind.REFUND))
        .neg(),
      count: Math.max(
        0,
        count(LoyaltyEntryKind.REDEEM) - count(LoyaltyEntryKind.REDEEM_REVERSAL),
      ),
    };
    return {
      currency: range.currency,
      outstanding: {
        amount: outstanding._sum.balance ?? ZERO,
        count: outstanding._count._all,
      },
      sold: { amount: sold._sum.amount ?? ZERO, count: sold._count._all },
      refunded: {
        amount: refunded._sum.refundAmount ?? ZERO,
        count: refunded._count._all,
      },
      redeemed,
      expired: {
        amount: sum(LoyaltyEntryKind.EXPIRE).neg(),
        count: count(LoyaltyEntryKind.EXPIRE),
      },
    };
  }

  /** Zones of the ACTIVE certificates of the brand: «Истекает» counts today in each. */
  private async activeTimezones(brandId: string): Promise<string[]> {
    const rows = await this.db.loyaltyAccount.groupBy({
      by: ['timezone'],
      where: {
        brandId,
        type: LoyaltyAccountType.CERTIFICATE,
        status: LoyaltyAccountStatus.ACTIVE,
        timezone: { not: null },
      },
    });
    return rows.flatMap((row) => (row.timezone ? [row.timezone] : []));
  }

  /** The active locations the certificate is valid at: its snapshot, or all of the brand's. */
  private async validLocations(row: CertificateDetailRow) {
    const active = await this.locations.listByBrand(row.brandId);
    const ids = new Set(row.locations.map((location) => location.locationId));
    return active
      .filter((location) => row.allLocations || ids.has(location.id))
      .map((location) => ({
        id: location.id,
        name: location.name,
        city: location.city,
        addressLine: location.addressLine,
        phone: location.phone,
      }));
  }

  /** How each sale order was paid: the methods of its active payment. */
  private async saleMethods(
    orderIds: readonly string[],
  ): Promise<Map<string, PaymentMethod[]>> {
    const totals = await this.payments.totalsByOrders(orderIds);
    return new Map(
      [...totals].map(([orderId, order]) => [
        orderId,
        [...new Set((order.payment?.payments ?? []).map((record) => record.method))],
      ]),
    );
  }
}
