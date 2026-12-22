import { Injectable, Logger } from '@nestjs/common';
import { MailingCampaign, MailingCampaignStatus, SmsMessageKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import {
  MAILING_CAMPAIGN_BATCH,
  MAILING_CAMPAIGN_BATCH_TIMEOUT_MS,
} from '../constants/mailing.constants.js';
import { MailingDispatchOutcome } from '../enums/mailing-dispatch-outcome.enum.js';
import { MailingCampaignSent } from '../events/mailing.events.js';
import { MailingCampaignFilters } from '../interfaces/mailing-campaign-filters.interface.js';
import { MailingPromotionChoice } from '../interfaces/mailing-promotion-choice.interface.js';
import { mailingUtmCampaign } from '../rules/mailing-link.rules.js';
import { livePromotionSets, promotionForLocation } from '../rules/mailing-promotions.rules.js';
import { MailingAudienceService } from './mailing-audience.service.js';
import { MailingBrandService } from './mailing-brand.service.js';
import { MailingCampaignRulesService } from './mailing-campaign-rules.service.js';
import { MailingDispatchService } from './mailing-dispatch.service.js';
import { MailingPromotionsService } from './mailing-promotions.service.js';

/**
 * Sends a one-off mailing that is SENDING (docs/mailings-api.md, section 3.6): the audience is
 * counted at this moment and goes in batches of 500 clients in id order, one transaction each
 * with the messages, skips and counters; the last batch moves the mailing to SENT and publishes
 * `mailing.campaign-sent`. A run after a crash goes again: clients with a send are left alone.
 */
@Injectable()
export class MailingCampaignSenderService {
  private readonly logger = new Logger(MailingCampaignSenderService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly brand: MailingBrandService,
    private readonly audience: MailingAudienceService,
    private readonly promotions: MailingPromotionsService,
    private readonly rules: MailingCampaignRulesService,
    private readonly dispatcher: MailingDispatchService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async send(campaign: MailingCampaign, actor: AuditActor): Promise<void> {
    if (campaign.status !== MailingCampaignStatus.SENDING) return;
    const now = new Date();
    const context = await this.brand.context(campaign.brandId);
    const filters = campaign.filters as unknown as MailingCampaignFilters;
    const [entries, frequencyDays, options, labels] = await Promise.all([
      this.audience.audience(context, filters, now),
      this.brand.frequencyDays(campaign.brandId),
      this.promotions.options(context.locations, now),
      this.rules.labels(context, [campaign], now),
    ]);
    const live = livePromotionSets(options);
    const choices = campaign.promotions as unknown as MailingPromotionChoice[];
    const location = new Map(context.locations.map((item) => [item.id, item]));
    const brandLocationIds = context.locations.map((item) => item.id);
    const batches: (typeof entries)[] = [];
    for (let start = 0; start < entries.length; start += MAILING_CAMPAIGN_BATCH)
      batches.push(entries.slice(start, start + MAILING_CAMPAIGN_BATCH));
    if (!batches.length) batches.push([]);

    for (const [index, batch] of batches.entries()) {
      const last = index === batches.length - 1;
      await withTransactionRetry('mailing-campaign', () =>
        this.db.$transaction(
          async (tx) => {
            let queued = 0;
            let skipped = 0;
            for (const entry of batch) {
              const outcome = await this.dispatcher.dispatch(tx, {
                brandId: campaign.brandId,
                brandLocationIds,
                clientId: entry.clientId,
                scenario: null,
                campaignId: campaign.id,
                occasionKey: campaign.id,
                kind: SmsMessageKind.MAILING_CAMPAIGN,
                location: location.get(entry.locationId) ?? null,
                template: campaign.text,
                service: '',
                staff: '',
                serviceId: null,
                staffId: null,
                priceRuleId: promotionForLocation(choices, entry.locationId, live),
                utmCampaign: mailingUtmCampaign({ campaignId: campaign.id }),
                frequencyDays,
                now,
              });
              if (outcome === MailingDispatchOutcome.QUEUED) queued += 1;
              if (outcome === MailingDispatchOutcome.SKIPPED) skipped += 1;
            }
            const updated = await tx.mailingCampaign.update({
              where: { id: campaign.id },
              data: { queued: { increment: queued }, skipped: { increment: skipped } },
            });
            if (!last) return;
            const { count } = await tx.mailingCampaign.updateMany({
              where: { id: campaign.id, status: MailingCampaignStatus.SENDING },
              data: { status: MailingCampaignStatus.SENT, sentAt: now },
            });
            if (!count) return;
            await this.publisher.publish(tx, MailingCampaignSent, {
              brandId: campaign.brandId,
              actor,
              subject: { type: AuditEntity.MAILING_CAMPAIGN, id: campaign.id },
              data: { campaignId: campaign.id, queued: updated.queued, skipped: updated.skipped },
              audit: {
                entityType: AuditEntity.MAILING_CAMPAIGN,
                entityId: campaign.id,
                eventType: AuditEvent.MAILING_CAMPAIGN_SENT,
                actionType: AuditActionType.ACTION,
                payload: {
                  audience: labels.get(campaign.id) ?? '',
                  queued: updated.queued,
                  skipped: updated.skipped,
                },
              },
            });
          },
          { timeout: MAILING_CAMPAIGN_BATCH_TIMEOUT_MS },
        ),
      );
    }
    this.logger.log(`mailing campaign sent: id=${campaign.id} clients=${entries.length}`);
  }
}

