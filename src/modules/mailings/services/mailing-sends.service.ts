import { Injectable } from '@nestjs/common';
import { MailingSendStatus, Prisma, SmsMessageStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { ClientMailingReadService } from '../../clients/services/client-mailing-read.service.js';
import { MailingSendSearchRequestDto } from '../dto/mailing-send-search-request.dto.js';
import { MailingSendSearchResponseDto } from '../dto/mailing-send-search-response.dto.js';
import { MailingSendDto } from '../dto/mailing-send.dto.js';
import { MailingSendStatusFilter } from '../enums/mailing-send-status-filter.enum.js';
import { mailingSendRowStatus } from '../rules/mailing-send-status.rules.js';
import { MailingBrandService } from './mailing-brand.service.js';
import { MailingStatsService } from './mailing-stats.service.js';

/** SMS statuses behind each status filter of the log. */
const SMS_STATUSES: Partial<Record<MailingSendStatusFilter, SmsMessageStatus[]>> = {
  [MailingSendStatusFilter.SENT]: [SmsMessageStatus.SENT],
  [MailingSendStatusFilter.DELIVERED]: [SmsMessageStatus.DELIVERED],
  [MailingSendStatusFilter.FAILED]: [
    SmsMessageStatus.NOT_DELIVERED,
    SmsMessageStatus.FAILED,
    SmsMessageStatus.UNKNOWN,
  ],
};

/** The mailing log, newest first (docs/mailings-api.md, section 3.7). */
@Injectable()
export class MailingSendsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brand: MailingBrandService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly clients: ClientMailingReadService,
    private readonly stats: MailingStatsService,
  ) {}

  async page(brandId: string, dto: MailingSendSearchRequestDto): Promise<MailingSendSearchResponseDto> {
    const context = await this.brand.context(brandId);
    const where = await this.where(
      brandId,
      context.locations.map((location) => location.id),
      dto,
    );
    const [rows, total] = await Promise.all([
      this.db.mailingSend.findMany({
        where,
        orderBy: [{ sendAt: 'desc' }, { id: 'desc' }],
        skip: (dto.page - 1) * dto.pageSize,
        take: dto.pageSize,
      }),
      this.db.mailingSend.count({ where }),
    ]);
    const sent = rows.filter((row) => row.status === MailingSendStatus.QUEUED && row.smsMessageId);
    const campaignIds = [...new Set(rows.flatMap((row) => (row.campaignId ? [row.campaignId] : [])))];
    const [targets, statuses, campaigns, attributed] = await Promise.all([
      this.clients.targets([...new Set(rows.map((row) => row.clientId))]),
      this.notifications.smsStatuses(sent.map((row) => row.smsMessageId!)),
      this.db.mailingCampaign.findMany({
        where: { id: { in: campaignIds } },
        select: { id: true, text: true },
      }),
      this.stats.attributed(brandId, sent),
    ]);
    const campaignText = new Map(campaigns.map((campaign) => [campaign.id, campaign.text]));
    const locationName = new Map(context.locations.map((location) => [location.id, location.name]));
    const booking = new Map<string, (typeof attributed)[number]['booking']>();
    for (const item of attributed.sort((a, b) => a.booking.createdAt.getTime() - b.booking.createdAt.getTime()))
      if (!booking.has(item.sendId)) booking.set(item.sendId, item.booking);

    const items: MailingSendDto[] = rows.map((row) => {
      const target = targets.get(row.clientId);
      const sms = row.smsMessageId ? statuses.get(row.smsMessageId) : undefined;
      const touch = booking.get(row.id);
      return {
        id: row.id,
        sendAt: row.sendAt.toISOString(),
        client: {
          id: row.clientId,
          name: target ? `${target.firstName} ${target.lastName}`.trim() : '',
          phone: target?.phone ?? '',
        },
        source: row.scenario
          ? { scenario: row.scenario }
          : { campaignId: row.campaignId!, text: campaignText.get(row.campaignId!) ?? '' },
        locationId: row.locationId,
        locationName: row.locationId ? (locationName.get(row.locationId) ?? null) : null,
        status: mailingSendRowStatus(row.status, sms?.status ?? null),
        skipReason: row.skipReason,
        smsErrorCode: sms?.errorCode ?? null,
        booking: touch
          ? {
              id: touch.id,
              locationId: touch.locationId,
              startAt: touch.startAt.toISOString(),
              status: touch.status,
            }
          : null,
      };
    });
    return new MailingSendSearchResponseDto(items, dto.page, dto.pageSize, total);
  }

  private async where(
    brandId: string,
    locationIds: readonly string[],
    dto: MailingSendSearchRequestDto,
  ): Promise<Prisma.MailingSendWhereInput> {
    const from = dto.from ? new Date(dto.from) : null;
    const to = dto.to ? new Date(dto.to) : null;
    const and: Prisma.MailingSendWhereInput[] = [{ brandId }];
    if (dto.scenario) and.push({ scenario: dto.scenario });
    if (dto.campaignId) and.push({ campaignId: dto.campaignId });
    if (dto.locationId) and.push({ locationId: dto.locationId });
    if (from) and.push({ sendAt: { gte: from } });
    if (to) and.push({ sendAt: { lt: to } });
    const search = dto.search?.trim();
    if (search) and.push({ clientId: { in: await this.clients.searchIds(brandId, search) } });
    switch (dto.status) {
      case MailingSendStatusFilter.SKIPPED:
        and.push({ status: MailingSendStatus.SKIPPED });
        break;
      case MailingSendStatusFilter.CANCELLED:
        and.push({ status: MailingSendStatus.QUEUED, smsMessageId: null });
        break;
      case undefined:
        break;
      default:
        and.push({
          status: MailingSendStatus.QUEUED,
          smsMessageId: {
            in: await this.notifications.mailingSmsIdsWithStatus(locationIds, SMS_STATUSES[dto.status] ?? [], {
              from,
              to,
            }),
          },
        });
    }
    return { AND: and };
  }
}
