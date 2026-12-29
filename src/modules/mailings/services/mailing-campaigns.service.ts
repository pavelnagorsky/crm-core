import { HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { MailingCampaign, MailingCampaignStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { MAILING_CAMPAIGN_STALE_MINUTES } from '../constants/mailing.constants.js';
import { MailingCampaignSearchResponseDto } from '../dto/mailing-campaign-search-response.dto.js';
import { MailingCampaignDto } from '../dto/mailing-campaign.dto.js';
import { MailingStatsDto } from '../dto/mailing-stats.dto.js';
import { SaveMailingCampaignDto } from '../dto/save-mailing-campaign.dto.js';
import {
  MailingCampaignCancelled,
  MailingCampaignScheduled,
  MailingCampaignUpdated,
} from '../events/mailing.events.js';
import { MAILING_CAMPAIGN_AUDIT_FIELDS, MailingCampaignAuditShape } from '../fields/mailing-campaign.fields.js';
import { MailingBrandContext } from '../interfaces/mailing-brand-context.interface.js';
import { MailingPromotionChoice } from '../interfaces/mailing-promotion-choice.interface.js';
import { normalizedCampaignFilters } from '../rules/mailing-campaign-filters.rules.js';
import { MailingBrandService } from './mailing-brand.service.js';
import { MailingCampaignRulesService } from './mailing-campaign-rules.service.js';
import { MailingCampaignSenderService } from './mailing-campaign-sender.service.js';
import { MailingPromotionsService } from './mailing-promotions.service.js';
import { MailingStatsService } from './mailing-stats.service.js';

const MINUTE_MS = 60_000;

/** One-off mailings of a brand: send now, plan, change and cancel a planned one, the list. */
@Injectable()
export class MailingCampaignsService {
  private readonly logger = new Logger(MailingCampaignsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly brand: MailingBrandService,
    private readonly rules: MailingCampaignRulesService,
    private readonly sender: MailingCampaignSenderService,
    private readonly promotions: MailingPromotionsService,
    private readonly stats: MailingStatsService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /**
   * A new mailing: without `scheduledAt` it goes out in this request (400 MAILING_AUDIENCE_EMPTY
   * when it reaches nobody), with it the mailing is planned. A repeat with the same
   * Idempotency-Key returns the first mailing and sends nothing.
   */
  async create(
    brandId: string,
    idempotencyKey: string,
    dto: SaveMailingCampaignDto,
    actor: AuditActor,
    authorId: string,
  ): Promise<MailingCampaignDto> {
    const replay = await this.byKey(brandId, idempotencyKey);
    if (replay) return this.dto(brandId, replay);
    const now = new Date();
    const context = await this.brand.context(brandId);
    await this.rules.assertSavable(context, dto, now);
    if (
      !dto.scheduledAt &&
      (await this.rules.preview(brandId, dto.filters)).recipients === 0
    )
      throw new AppException(
        ErrorCode.MAILING_AUDIENCE_EMPTY,
        HttpStatus.BAD_REQUEST,
      );

    let campaign: MailingCampaign;
    try {
      campaign = await this.db.$transaction(async () => {
        const created = await this.db.mailingCampaign.create({
          data: {
            brandId,
            authorId,
            authorName: actor.name.slice(0, 201),
            filters: this.json(normalizedCampaignFilters(dto.filters)),
            text: dto.text.trim(),
            promotions: this.json(this.choices(dto.promotions)),
            status: dto.scheduledAt
              ? MailingCampaignStatus.SCHEDULED
              : MailingCampaignStatus.SENDING,
            scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
            idempotencyKey,
          },
        });
        if (created.scheduledAt)
          await this.publishScheduled(context, created, actor, now);
        return created;
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION
      )
        throw error;
      const first = await this.byKey(brandId, idempotencyKey);
      if (!first) throw error;
      return this.dto(brandId, first);
    }
    this.logger.log(
      `mailing campaign created: id=${campaign.id} brandId=${brandId} status=${campaign.status}`,
    );
    await this.sender.send(campaign, actor);
    return this.dto(brandId, await this.find(brandId, campaign.id));
  }

  async page(
    brandId: string,
    page: number,
    pageSize: number,
  ): Promise<MailingCampaignSearchResponseDto> {
    const offset = (page - 1) * pageSize;
    const [scheduledTotal, total] = await Promise.all([
      this.db.mailingCampaign.count({
        where: { brandId, status: MailingCampaignStatus.SCHEDULED },
      }),
      this.db.mailingCampaign.count({ where: { brandId } }),
    ]);
    const scheduled =
      offset < scheduledTotal
        ? await this.db.mailingCampaign.findMany({
            where: { brandId, status: MailingCampaignStatus.SCHEDULED },
            orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
            skip: offset,
            take: pageSize,
          })
        : [];
    const others =
      scheduled.length < pageSize
        ? await this.db.mailingCampaign.findMany({
            where: {
              brandId,
              status: { not: MailingCampaignStatus.SCHEDULED },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: Math.max(0, offset - scheduledTotal),
            take: pageSize - scheduled.length,
          })
        : [];
    const items = await this.dtos(brandId, [...scheduled, ...others]);
    return new MailingCampaignSearchResponseDto(items, page, pageSize, total);
  }

  async get(brandId: string, id: string): Promise<MailingCampaignDto> {
    return this.dto(brandId, await this.find(brandId, id));
  }

  /** Changes a planned mailing; 409 MAILING_CAMPAIGN_NOT_SCHEDULED once it went out or was cancelled. */
  async update(
    brandId: string,
    id: string,
    dto: SaveMailingCampaignDto,
    actor: AuditActor,
  ): Promise<MailingCampaignDto> {
    const before = await this.find(brandId, id);
    this.assertScheduled(before);
    const now = new Date();
    const context = await this.brand.context(brandId);
    if (!dto.scheduledAt)
      throw new AppException(
        ErrorCode.MAILING_CAMPAIGN_SCHEDULE_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    await this.rules.assertSavable(context, dto, now);
    const filters = normalizedCampaignFilters(dto.filters);
    const promotions = this.choices(dto.promotions);
    const data = {
      filters: this.json(filters),
      text: dto.text.trim(),
      promotions: this.json(promotions),
      scheduledAt: new Date(dto.scheduledAt),
    };
    const after: MailingCampaign = {
      ...before,
      text: data.text,
      scheduledAt: data.scheduledAt,
      filters: filters as unknown as Prisma.JsonValue,
      promotions: promotions as unknown as Prisma.JsonValue,
    };
    const [beforeShape, afterShape] = await this.auditShapes(
      context,
      [before, after],
      now,
    );
    const changes = diffFields(
      beforeShape,
      afterShape,
      MAILING_CAMPAIGN_AUDIT_FIELDS,
    );
    await this.db.$transaction(async () => {
      const { count } = await this.db.mailingCampaign.updateMany({
        where: { id, brandId, status: MailingCampaignStatus.SCHEDULED },
        data,
      });
      if (!count) throw this.notScheduled();
      if (changes.length)
        await this.publisher.publish(MailingCampaignUpdated, {
          brandId,
          actor,
          subject: { type: AuditEntity.MAILING_CAMPAIGN, id },
          data: { campaignId: id },
          audit: {
            entityType: AuditEntity.MAILING_CAMPAIGN,
            entityId: id,
            eventType: AuditEvent.MAILING_CAMPAIGN_UPDATED,
            actionType: AuditActionType.MODIFY,
            payload: { audience: afterShape.campaignAudience, changes },
          },
        });
    });
    return this.get(brandId, id);
  }

  /** Cancels a planned mailing; 409 MAILING_CAMPAIGN_NOT_SCHEDULED once it went out or was cancelled. */
  async cancel(
    brandId: string,
    id: string,
    actor: AuditActor,
  ): Promise<MailingCampaignDto> {
    const campaign = await this.find(brandId, id);
    this.assertScheduled(campaign);
    const now = new Date();
    const context = await this.brand.context(brandId);
    const audience =
      (await this.rules.labels(context, [campaign], now)).get(id) ?? '';
    await this.db.$transaction(async () => {
      const { count } = await this.db.mailingCampaign.updateMany({
        where: { id, brandId, status: MailingCampaignStatus.SCHEDULED },
        data: { status: MailingCampaignStatus.CANCELLED },
      });
      if (!count) throw this.notScheduled();
      await this.publisher.publish(MailingCampaignCancelled, {
        brandId,
        actor,
        subject: { type: AuditEntity.MAILING_CAMPAIGN, id },
        data: { campaignId: id },
        audit: {
          entityType: AuditEntity.MAILING_CAMPAIGN,
          entityId: id,
          eventType: AuditEvent.MAILING_CAMPAIGN_CANCELLED,
          actionType: AuditActionType.MODIFY,
          payload: { audience },
        },
      });
    });
    return this.get(brandId, id);
  }

  /**
   * The cron's part: planned mailings whose moment came start sending, and a mailing left
   * SENDING by a lost process goes on.
   */
  async sendDue(now: Date): Promise<void> {
    const due = await this.db.mailingCampaign.findMany({
      where: {
        OR: [
          {
            status: MailingCampaignStatus.SCHEDULED,
            scheduledAt: { lte: now },
          },
          {
            status: MailingCampaignStatus.SENDING,
            updatedAt: {
              lt: new Date(
                now.getTime() - MAILING_CAMPAIGN_STALE_MINUTES * MINUTE_MS,
              ),
            },
          },
        ],
      },
      orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
    });
    for (const campaign of due) {
      try {
        if (campaign.status === MailingCampaignStatus.SCHEDULED) {
          const { count } = await this.db.mailingCampaign.updateMany({
            where: { id: campaign.id, status: MailingCampaignStatus.SCHEDULED },
            data: { status: MailingCampaignStatus.SENDING },
          });
          if (!count) continue;
        }
        await this.sender.send(
          { ...campaign, status: MailingCampaignStatus.SENDING },
          SYSTEM_ACTOR,
        );
      } catch (error) {
        this.logger.error(
          `mailing campaign send failed: id=${campaign.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  private async dtos(
    brandId: string,
    rows: readonly MailingCampaign[],
  ): Promise<MailingCampaignDto[]> {
    if (!rows.length) return [];
    const now = new Date();
    const context = await this.brand.context(brandId);
    const labels = await this.rules.labels(context, rows, now);
    return Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        status: row.status,
        text: row.text,
        filters: row.filters as unknown as MailingCampaignDto['filters'],
        promotions: row.promotions as unknown as MailingPromotionChoice[],
        authorName: row.authorName,
        scheduledAt: row.scheduledAt?.toISOString() ?? null,
        sentAt: row.sentAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        audience: labels.get(row.id) ?? '',
        stats:
          row.status === MailingCampaignStatus.SENT ||
          row.status === MailingCampaignStatus.SENDING
            ? MailingStatsDto.fromStats(
                await this.stats.stats(brandId, { campaignId: row.id }, now),
              )
            : null,
      })),
    );
  }

  private async dto(
    brandId: string,
    row: MailingCampaign,
  ): Promise<MailingCampaignDto> {
    return (await this.dtos(brandId, [row]))[0];
  }

  private async auditShapes(
    context: MailingBrandContext,
    rows: readonly MailingCampaign[],
    now: Date,
  ): Promise<MailingCampaignAuditShape[]> {
    const labels = await this.rules.labels(
      context,
      rows.map((row, index) => ({ ...row, id: String(index) })),
      now,
    );
    const choices = rows.map(
      (row) => row.promotions as unknown as MailingPromotionChoice[],
    );
    const names = await this.promotions.names(choices.flat());
    const locationName = new Map(
      context.locations.map((location) => [location.id, location.name]),
    );
    return rows.map((row, index) => ({
      campaignAudience: labels.get(String(index)) ?? '',
      campaignText: row.text,
      campaignPromotions: choices[index]
        .map(
          (choice) =>
            `${locationName.get(choice.locationId) ?? ''}: «${names.get(choice.priceRuleId) ?? ''}»`,
        )
        .join('; '),
      scheduledAt: row.scheduledAt?.toISOString() ?? null,
    }));
  }

  private async publishScheduled(
    context: MailingBrandContext,
    campaign: MailingCampaign,
    actor: AuditActor,
    now: Date,
  ): Promise<void> {
    const audience =
      (await this.rules.labels(context, [campaign], now)).get(campaign.id) ??
      '';
    const scheduledAt = campaign.scheduledAt!.toISOString();
    await this.publisher.publish(MailingCampaignScheduled, {
      brandId: campaign.brandId,
      actor,
      subject: { type: AuditEntity.MAILING_CAMPAIGN, id: campaign.id },
      data: { campaignId: campaign.id, scheduledAt },
      audit: {
        entityType: AuditEntity.MAILING_CAMPAIGN,
        entityId: campaign.id,
        eventType: AuditEvent.MAILING_CAMPAIGN_SCHEDULED,
        actionType: AuditActionType.CREATE,
        payload: { audience, scheduledAt },
      },
    });
  }

  private byKey(
    brandId: string,
    idempotencyKey: string,
  ): Promise<MailingCampaign | null> {
    return this.db.mailingCampaign.findUnique({
      where: { brandId_idempotencyKey: { brandId, idempotencyKey } },
    });
  }

  private async find(brandId: string, id: string): Promise<MailingCampaign> {
    const row = await this.db.mailingCampaign.findFirst({
      where: { id, brandId },
    });
    if (!row) throw new NotFoundException('Mailing not found');
    return row;
  }

  private assertScheduled(campaign: MailingCampaign): void {
    if (campaign.status !== MailingCampaignStatus.SCHEDULED)
      throw this.notScheduled();
  }

  private notScheduled(): AppException {
    return new AppException(
      ErrorCode.MAILING_CAMPAIGN_NOT_SCHEDULED,
      HttpStatus.CONFLICT,
    );
  }

  private choices(
    list: readonly MailingPromotionChoice[],
  ): MailingPromotionChoice[] {
    return list.map(({ locationId, priceRuleId }) => ({
      locationId,
      priceRuleId,
    }));
  }

  private json(value: object): Prisma.InputJsonValue {
    return value as Prisma.InputJsonValue;
  }
}
