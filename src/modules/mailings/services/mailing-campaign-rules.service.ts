import { HttpStatus, Injectable } from '@nestjs/common';
import { MailingCampaign, MailingSendStatus, MailingSkipReason } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { SmsTextFamily } from '../../client-notifications/enums/sms-text-family.enum.js';
import { ClientMailingReadService } from '../../clients/services/client-mailing-read.service.js';
import { LoyaltyAudienceFacade } from '../../loyalty/loyalty-audience.facade.js';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { MailingCampaignPreviewDto } from '../dto/mailing-campaign-preview.dto.js';
import { SaveMailingCampaignDto } from '../dto/save-mailing-campaign.dto.js';
import { MailingAudienceNames } from '../interfaces/mailing-audience-names.interface.js';
import { MailingBrandContext } from '../interfaces/mailing-brand-context.interface.js';
import { MailingCampaignFilters } from '../interfaces/mailing-campaign-filters.interface.js';
import { campaignAudienceLabel, campaignFiltersProblem } from '../rules/mailing-campaign-filters.rules.js';
import { campaignScheduleZone } from '../rules/mailing-campaign-zone.rules.js';
import { livePromotionSets, promotionChoicesValid } from '../rules/mailing-promotions.rules.js';
import { scheduleValid } from '../rules/mailing-schedule.rules.js';
import { frequencySince, mailingSkipReason, recentlyMessaged } from '../rules/mailing-skip.rules.js';
import { MailingAudienceService } from './mailing-audience.service.js';
import { MailingBrandService } from './mailing-brand.service.js';
import { MailingPromotionsService } from './mailing-promotions.service.js';

/** Clients read at once for the preview. */
const TARGET_CHUNK = 5000;

/** Checks, preview and the audience line of one-off mailings (docs/mailings-api.md, section 3.6). */
@Injectable()
export class MailingCampaignRulesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brand: MailingBrandService,
    private readonly audience: MailingAudienceService,
    private readonly promotions: MailingPromotionsService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly clients: ClientMailingReadService,
    private readonly staff: StaffService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly bonusPrograms: BonusProgramFacade,
    private readonly loyalty: LoyaltyAudienceFacade,
  ) {}

  /**
   * 400 when the mailing cannot be saved: filters outside the brand (VALIDATION_ERROR), the text
   * (SMS_TEXT_*), a promotion (MAILING_PROMOTION_INVALID), the moment
   * (MAILING_CAMPAIGN_SCHEDULE_INVALID).
   */
  async assertSavable(context: MailingBrandContext, dto: SaveMailingCampaignDto, now: Date): Promise<void> {
    await this.assertFilters(context, dto.filters);
    const locationIds = context.locations.map((location) => location.id);
    this.notifications.assertMailingText(
      dto.text,
      SmsTextFamily.MAILING_CAMPAIGN,
      await this.notifications.mailingLengthContext(locationIds),
      'text',
    );
    const options = await this.promotions.options(context.locations, now);
    if (!promotionChoicesValid(dto.promotions, livePromotionSets(options)))
      throw new AppException(ErrorCode.MAILING_PROMOTION_INVALID, HttpStatus.BAD_REQUEST);
    if (dto.scheduledAt) {
      const zone = campaignScheduleZone(context.locations, dto.filters.locationIds, context.timezone);
      if (!scheduleValid(new Date(dto.scheduledAt), now, zone))
        throw new AppException(ErrorCode.MAILING_CAMPAIGN_SCHEDULE_INVALID, HttpStatus.BAD_REQUEST);
    }
  }

  /** 400 VALIDATION_ERROR when a filter names something outside the brand or the programs it runs. */
  async assertFilters(context: MailingBrandContext, filters: MailingCampaignFilters): Promise<void> {
    const names = await this.names(context, [filters]);
    const [program, abonements] = await Promise.all([
      this.bonusPrograms.find(context.brandId),
      filters.abonementEnding ? this.loyalty.hasAbonementTemplates(context.brandId) : false,
    ]);
    const field = campaignFiltersProblem(filters, {
      locationIds: new Set(names.locations.keys()),
      staffIds: new Set(names.staff.keys()),
      serviceIds: new Set(names.services.keys()),
      levelIds: program?.enabled ? new Set(program.levels.map((level) => level.id)) : null,
      abonements,
    });
    if (field)
      throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [
        { field, error: 'The filter cannot be used in this brand' },
      ]);
  }

  /** Who the mailing reaches now and who it would skip, by reason and by location. */
  async preview(brandId: string, filters: MailingCampaignFilters): Promise<MailingCampaignPreviewDto> {
    const now = new Date();
    const context = await this.brand.context(brandId);
    await this.assertFilters(context, filters);
    const [entries, frequencyDays] = await Promise.all([
      this.audience.audience(context, filters, now),
      this.brand.frequencyDays(brandId),
    ]);
    // The frequency counts from the moment the message goes out, as the send does: at night that
    // is 9:00 tomorrow of the sending location, not now. Every such moment is now or later, so
    // messages after `frequencySince(now)` hold every one that can be too close.
    const [recent, sendAts] = await Promise.all([
      this.db.mailingSend.groupBy({
        by: ['clientId'],
        where: {
          brandId,
          status: MailingSendStatus.QUEUED,
          smsMessageId: { not: null },
          sendAt: { gt: frequencySince(now, frequencyDays) },
        },
        _max: { sendAt: true },
      }),
      Promise.all(
        context.locations.map(
          async (item) => [item.id, await this.notifications.eventSendAt(item.id, now)] as const,
        ),
      ),
    ]);
    const lastSendAt = new Map(recent.map((row) => [row.clientId, row._max.sendAt]));
    const sendAtOf = new Map(sendAts);
    const location = new Map(context.locations.map((item) => [item.id, item]));
    const skipped = new Map<MailingSkipReason, number>();
    const byLocation = new Map<string, number>();
    for (let start = 0; start < entries.length; start += TARGET_CHUNK) {
      const chunk = entries.slice(start, start + TARGET_CHUNK);
      const targets = await this.clients.targets(chunk.map((entry) => entry.clientId));
      for (const entry of chunk) {
        const target = targets.get(entry.clientId);
        if (!target) continue;
        const from = location.get(entry.locationId);
        const reason = mailingSkipReason({
          optedOut: target.optedOut,
          banned: target.banned,
          futureBooking: false,
          recentlyMessaged: recentlyMessaged(
            lastSendAt.get(entry.clientId) ?? null,
            sendAtOf.get(entry.locationId) ?? now,
            frequencyDays,
          ),
          smsReady: from?.smsReady ?? false,
          bookingPage: from?.page != null,
        });
        if (reason) skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
        else byLocation.set(entry.locationId, (byLocation.get(entry.locationId) ?? 0) + 1);
      }
    }
    return {
      recipients: [...byLocation.values()].reduce((sum, count) => sum + count, 0),
      skipped: [...skipped].map(([reason, count]) => ({ reason, count })),
      byLocation: [...byLocation].map(([locationId, recipients]) => ({ locationId, recipients })),
    };
  }

  /** The audience line of each mailing, by id. */
  async labels(
    context: MailingBrandContext,
    campaigns: readonly Pick<MailingCampaign, 'id' | 'filters'>[],
    now: Date,
  ): Promise<Map<string, string>> {
    const filters = campaigns.map((campaign) => campaign.filters as unknown as MailingCampaignFilters);
    const names = await this.names(context, filters);
    const year = Number(TimeUtils.zonedDateStr(now, context.timezone).slice(0, 4));
    return new Map(
      campaigns.map((campaign, index) => [campaign.id, campaignAudienceLabel(filters[index], names, year)]),
    );
  }

  /** Names of the locations, staff, services and levels the filters name, within the brand. */
  private async names(
    context: MailingBrandContext,
    list: readonly MailingCampaignFilters[],
  ): Promise<MailingAudienceNames> {
    const locationIds = context.locations.map((location) => location.id);
    const staffIds = [...new Set(list.flatMap((filters) => filters.staffIds))];
    const serviceIds = [...new Set(list.flatMap((filters) => filters.serviceIds))];
    const wantLevels = list.some((filters) => filters.levelIds.length > 0);
    const [staff, services, program] = await Promise.all([
      this.staff.namesInLocations(locationIds, staffIds),
      this.catalog.serviceTitlesIn(locationIds, serviceIds),
      wantLevels ? this.bonusPrograms.find(context.brandId) : null,
    ]);
    return {
      locations: new Map(context.locations.map((location) => [location.id, location.name])),
      staff,
      services: new Map(services.map((service) => [service.id, service.title])),
      levels: new Map((program?.levels ?? []).map((level) => [level.id, level.name])),
    };
  }
}
