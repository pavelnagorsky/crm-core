import { Injectable } from '@nestjs/common';
import { soldAccount } from '../rules/loyalty-sale.rules.js';
import { Sold } from '../interfaces/sold.interface.js';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  ABONEMENT_NOTICE_INCLUDE,
  ABONEMENT_PUBLIC_INCLUDE,
  AbonementNoticeRow,
} from '../constants/abonement-public.include.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { PublicAbonement } from '../interfaces/public-abonement.interface.js';
import { publicAbonement } from '../rules/public-abonement.rules.js';
import { AbonementReserveQuery } from './abonement-reserve.query.js';

/** Abonements of a client as guests of online booking see them (docs/loyalty-stage3-api.md, section 9). */
@Injectable()
export class AbonementPublicReadsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly reserve: AbonementReserveQuery,
  ) {}

  /** The abonement with its client and composition for a notice; null when there is none. */
  async forNotice(
    accountId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<Sold<AbonementNoticeRow> | null> {
    const row = await tx.loyaltyAccount.findFirst({
      where: { id: accountId, type: LoyaltyAccountType.ABONEMENT },
      include: ABONEMENT_NOTICE_INCLUDE,
    });
    return row && soldAccount(row);
  }

  /**
   * ACTIVE abonements of the client that work at one of the locations, soonest last day first (a term
   * that has not started goes last). Free visits are the balance minus the reserve
   * (`AbonementReserveQuery`), the same one pricing gives at booking time.
   */
  async usableForClient(
    brandId: string,
    clientId: string,
    locationIds: readonly string[],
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
    const { byCounter: reserved } = await this.reserve.reserve(
      rows.map((row) => row.id),
    );
    return rows.flatMap((row) => {
      const listed = publicAbonement(
        row,
        locationIds,
        reserved,
        TimeUtils.zonedDateStr(now, soldAccount(row).timezone),
      );
      return listed ? [listed] : [];
    });
  }
}
