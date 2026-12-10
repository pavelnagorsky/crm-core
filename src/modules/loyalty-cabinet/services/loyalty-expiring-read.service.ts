import { Injectable } from '@nestjs/common';
import { LoyaltyAccountStatus, LoyaltyAccountType, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LocationService } from '../../location/services/location.service.js';
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import { certificateToday } from '../../loyalty/rules/certificate-validity.rules.js';
import { LOYALTY_EXPIRING_DEFAULT_DAYS } from '../constants/loyalty-cabinet.constants.js';
import { ExpiringAccountItemDto } from '../dto/expiring-account-item.dto.js';
import { ExpiringRequestDto } from '../dto/expiring-request.dto.js';
import { ExpiringResponseDto } from '../dto/expiring-response.dto.js';
import { ExpiryRemindSummaryDto } from '../dto/expiry-remind-summary.dto.js';
import { ExpiringAccountRow } from '../interfaces/expiring-account-row.interface.js';
import { expiryRemindSummary } from '../rules/expiry-remind-summary.rules.js';

const ABONEMENT_TITLE = 'Абонемент';

/** «Сгорят в ближайшие 30 дней» of the analytics: the ACTIVE accounts sold at the location that end soon. */
@Injectable()
export class LoyaltyExpiringReadService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
  ) {}

  async list(
    locationId: string,
    dto: ExpiringRequestDto,
    now = new Date(),
  ): Promise<ExpiringResponseDto> {
    const rows = await this.rows(locationId, dto.days, now);
    const start = (dto.page - 1) * dto.pageSize;
    const sum = (type: LoyaltyAccountType) =>
      rows
        .filter((row) => row.type === type)
        .reduce((total, row) => total.plus(row.balance), new Prisma.Decimal(0))
        .toNumber();
    return new ExpiringResponseDto(
      rows.slice(start, start + dto.pageSize).map((row) => ExpiringAccountItemDto.fromRow(row)),
      dto.page,
      dto.pageSize,
      {
        count: rows.length,
        certificatesAmount: sum(LoyaltyAccountType.CERTIFICATE),
        abonementVisits: sum(LoyaltyAccountType.ABONEMENT),
        remind: ExpiryRemindSummaryDto.fromSummary(expiryRemindSummary(rows, now)),
      },
    );
  }

  /** Every account of the list, the nearest first: the export takes them all. */
  all(
    locationId: string,
    days = LOYALTY_EXPIRING_DEFAULT_DAYS,
    now = new Date(),
  ): Promise<ExpiringAccountRow[]> {
    return this.rows(locationId, days, now);
  }

  private async rows(
    locationId: string,
    days: number,
    now: Date,
  ): Promise<ExpiringAccountRow[]> {
    const { timezone } = await this.locations.getLocale(locationId);
    const limit = TimeUtils.dateOnly(
      TimeUtils.addDaysStr(certificateToday(now, timezone), days),
    );
    const accounts = await this.db.loyaltyAccount.findMany({
      where: {
        soldLocationId: locationId,
        status: LoyaltyAccountStatus.ACTIVE,
        balance: { gt: 0 },
        validUntil: { not: null, lte: limit },
      },
      select: {
        id: true,
        type: true,
        name: true,
        code: true,
        balance: true,
        validUntil: true,
        expiryReminderSentAt: true,
        client: {
          select: { id: true, firstName: true, lastName: true, phone: true },
        },
      },
      orderBy: [{ validUntil: 'asc' }, { id: 'asc' }],
    });
    return accounts.map((account) => {
      const { client } = account;
      const abonement = account.type === LoyaltyAccountType.ABONEMENT;
      return {
        accountId: account.id,
        type: account.type,
        clientId: client?.id ?? null,
        clientName: client ? `${client.firstName} ${client.lastName}`.trim() : null,
        clientPhone: client?.phone ?? null,
        title: abonement
          ? (account.name ?? ABONEMENT_TITLE)
          : formatCertificateCode(account.code ?? ''),
        visitsLeft: abonement ? account.balance.toNumber() : null,
        balance: account.balance,
        validUntil: TimeUtils.dateOnlyStr(account.validUntil!),
        remindedAt: account.expiryReminderSentAt,
        hasPhone: Boolean(client?.phone),
      };
    });
  }
}
