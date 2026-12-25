import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientMailingAudienceEntry } from '../interfaces/client-mailing-audience-entry.interface.js';
import { ClientMailingAudienceFilter } from '../interfaces/client-mailing-audience-filter.interface.js';
import { ClientMailingCoverage } from '../interfaces/client-mailing-coverage.interface.js';
import { ClientMailingTarget } from '../interfaces/client-mailing-target.interface.js';
import { clientSearchSql } from '../rules/client-list-sql.rules.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';

/**
 * Clients as the mailings module reads them (docs/mailings-api.md, sections 3 and 5): who may
 * get a message, birthdays by the location of the last visit, the base of a one-off mailing
 * audience over the client activity read model. Read only.
 */
@Injectable()
export class ClientMailingReadService {
  constructor(private readonly db: DatabaseService) {}

  /** The clients by id; unknown ids are absent. Inside `tx` when the decision is taken in one. */
  async targets(
    clientIds: readonly string[],
    tx: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, ClientMailingTarget>> {
    if (!clientIds.length) return new Map();
    const rows = await tx.client.findMany({
      where: { id: { in: [...clientIds] } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        mailingsOptOutAt: true,
        bannedAt: true,
      },
    });
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          firstName: row.firstName,
          lastName: row.lastName,
          phone: row.phone,
          optedOut: row.mailingsOptOutAt !== null,
          banned: row.bannedAt !== null,
        },
      ]),
    );
  }

  /** Clients whose last visit was at the location and whose birthday (MMDD) is one of these. */
  async birthdayClients(
    locationId: string,
    monthDays: readonly number[],
  ): Promise<{ clientId: string; birthMonthDay: number }[]> {
    if (!monthDays.length) return [];
    const rows = await this.db.client.findMany({
      where: {
        birthMonthDay: { in: [...monthDays] },
        activity: { lastVisitLocationId: locationId, visitsCount: { gt: 0 } },
      },
      select: { id: true, birthMonthDay: true },
    });
    return rows.map((row) => ({ clientId: row.id, birthMonthDay: row.birthMonthDay! }));
  }

  /** Clients of the brand with a visit that pass the filters, with the location of the last visit. */
  async audience(
    brandId: string,
    filter: ClientMailingAudienceFilter,
  ): Promise<ClientMailingAudienceEntry[]> {
    const lastVisitDay: Prisma.DateTimeNullableFilter = {};
    if (filter.lastVisitFrom) lastVisitDay.gte = TimeUtils.dateOnly(filter.lastVisitFrom);
    if (filter.lastVisitTo) lastVisitDay.lte = TimeUtils.dateOnly(filter.lastVisitTo);
    const rows = await this.db.clientActivity.findMany({
      where: {
        brandId,
        visitsCount: { gt: 0 },
        lastVisitLocationId: filter.locationIds.length
          ? { in: [...filter.locationIds] }
          : { not: null },
        ...(filter.lastVisitFrom || filter.lastVisitTo ? { lastVisitDay } : {}),
        ...(filter.birthMonth
          ? {
              client: {
                birthMonthDay: {
                  gte: filter.birthMonth * 100 + 1,
                  lte: filter.birthMonth * 100 + 31,
                },
              },
            }
          : {}),
      },
      select: { clientId: true, lastVisitLocationId: true, lastVisitAt: true },
      orderBy: { clientId: 'asc' },
    });
    return rows.map((row) => ({
      clientId: row.clientId,
      lastVisitLocationId: row.lastVisitLocationId!,
      lastVisitAt: row.lastVisitAt!,
    }));
  }

  /** Ids of the clients of the brand the text finds, as the client list searches. */
  async searchIds(brandId: string, search: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT c."id" FROM "Client" c
      WHERE c."brandId" = ${brandId} AND ${clientSearchSql(search)}
    `;
    return rows.map((row) => row.id);
  }

  async coverage(brandId: string): Promise<ClientMailingCoverage> {
    const [total, withBirthDate] = await Promise.all([
      this.db.client.count({ where: { brandId } }),
      this.db.client.count({ where: { brandId, birthDate: { not: null } } }),
    ]);
    return { withBirthDate, total };
  }
}
