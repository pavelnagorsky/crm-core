import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  ABONEMENT_NOTICE_INCLUDE,
  ABONEMENT_PUBLIC_INCLUDE,
  AbonementNoticeRow,
} from '../constants/abonement-public.include.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { PublicAbonement } from '../interfaces/public-abonement.interface.js';
import { publicAbonement } from '../rules/public-abonement.rules.js';

/** Bookings that no longer hold a visit of an abonement. */
const RELEASED_STATUSES: readonly BookingStatus[] = [
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
];

/** Abonements of a client as guests of online booking see them (docs/loyalty-stage3-api.md, section 9). */
@Injectable()
export class AbonementPublicReadsService {
  constructor(private readonly db: DatabaseService) {}

  /** The abonement with its client and composition for a notice; null when there is none. */
  async forNotice(
    accountId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<AbonementNoticeRow | null> {
    const row = await tx.loyaltyAccount.findFirst({
      where: { id: accountId, type: LoyaltyAccountType.ABONEMENT },
      include: ABONEMENT_NOTICE_INCLUDE,
    });
    return row;
  }

  /**
   * ACTIVE abonements of the client that work at the location, soonest last day first (a term
   * that has not started goes last). Free visits are the balance minus the visits held by
   * bookings that are not cancelled, deleted or no-shows and not written off yet.
   */
  async usableForClient(
    brandId: string,
    clientId: string,
    locationId: string,
    now = new Date(),
  ): Promise<PublicAbonement[]> {
    const rows = await this.db.loyaltyAccount.findMany({
      where: {
        brandId,
        clientId,
        type: LoyaltyAccountType.ABONEMENT,
        status: LoyaltyAccountStatus.ACTIVE,
      },
      include: ABONEMENT_PUBLIC_INCLUDE,
      orderBy: [{ validUntil: { sort: 'asc', nulls: 'last' } }, { issuedAt: 'asc' }],
    });
    if (rows.length === 0) return [];
    const held = await this.db.bookingItem.groupBy({
      by: ['abonementCounterId'],
      where: {
        abonementCounterId: {
          in: rows.flatMap((row) => row.counters.map((counter) => counter.id)),
        },
        booking: { deletedAt: null, status: { notIn: [...RELEASED_STATUSES] } },
        loyaltyEntries: { none: { kind: LoyaltyEntryKind.VISIT } },
      },
      _count: { _all: true },
    });
    const reserved = new Map(
      held.flatMap((group) =>
        group.abonementCounterId
          ? [[group.abonementCounterId, group._count._all] as const]
          : [],
      ),
    );
    return rows.flatMap((row) => {
      const listed = publicAbonement(
        row,
        locationId,
        reserved,
        TimeUtils.zonedDateStr(now, row.timezone),
      );
      return listed ? [listed] : [];
    });
  }
}
