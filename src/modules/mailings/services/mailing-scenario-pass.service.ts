import { Injectable, Logger } from '@nestjs/common';
import { MailingScenario, MailingScenarioType, Prisma, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientVisitReadService } from '../../bookings/aggregates/services/client-visit-read.service.js';
import { ClientMailingReadService } from '../../clients/services/client-mailing-read.service.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { dueDay } from '../../loyalty-bonuses/rules/bonus-daily.rules.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { MAILING_SEND_HOUR } from '../constants/mailing.constants.js';
import { MAILING_SCENARIO_DEFAULT_TEXTS, MAILING_SCENARIO_ORDER } from '../constants/mailing-default-texts.js';
import { MAILING_SCENARIO_SMS_KIND } from '../constants/mailing-sms-kinds.js';
import { MailingDispatchOutcome } from '../enums/mailing-dispatch-outcome.enum.js';
import { MailingScenarioPassDone } from '../events/mailing.events.js';
import { MailingBrandContext } from '../interfaces/mailing-brand-context.interface.js';
import { MailingLocation } from '../interfaces/mailing-location.interface.js';
import { MailingOccasion } from '../interfaces/mailing-occasion.interface.js';
import { MailingPassResult } from '../interfaces/mailing-pass-result.interface.js';
import { MailingPromotionChoice } from '../interfaces/mailing-promotion-choice.interface.js';
import { mailingUtmCampaign } from '../rules/mailing-link.rules.js';
import {
  birthdayTargets,
  inWindow,
  lapsedDueDay,
  mailingWindow,
} from '../rules/mailing-occasion.rules.js';
import { livePromotionSets, promotionForLocation } from '../rules/mailing-promotions.rules.js';
import { linesOfKind } from '../../staff/rules/performer-lines.rules.js';
import { MailingBrandService } from './mailing-brand.service.js';
import { MailingDispatchService } from './mailing-dispatch.service.js';
import { MailingPromotionsService } from './mailing-promotions.service.js';

/**
 * The daily scenario pass of each location (docs/mailings-api.md, section 5): once the send hour
 * has come and the day has no `MailingPass`, the occasions of the three scenarios from the
 * window are decided one by one, «День рождения» first, then «Пора повторить», then «Давно не
 * был», each in its own short transaction. The pass is stored only when every occasion went
 * through, so a failed one is tried again by the next run; handled occasions are left alone.
 */
@Injectable()
export class MailingScenarioPassService {
  private readonly logger = new Logger(MailingScenarioPassService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly brand: MailingBrandService,
    private readonly promotions: MailingPromotionsService,
    private readonly dispatcher: MailingDispatchService,
    private readonly clients: ClientMailingReadService,
    private readonly visits: ClientVisitReadService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** Brands with a scenario turned on. */
  async brandIds(): Promise<string[]> {
    const rows = await this.db.mailingScenario.findMany({
      where: { enabled: true },
      select: { brandId: true },
      distinct: ['brandId'],
      orderBy: { brandId: 'asc' },
    });
    return rows.map((row) => row.brandId);
  }

  /** Every location of the brand whose pass is due and not done. */
  async passBrand(brandId: string, now: Date): Promise<void> {
    const scenarios = (
      await this.db.mailingScenario.findMany({ where: { brandId, enabled: true } })
    ).sort((a, b) => MAILING_SCENARIO_ORDER.indexOf(a.type) - MAILING_SCENARIO_ORDER.indexOf(b.type));
    if (!scenarios.length) return;
    const context = await this.brand.context(brandId);
    const due = context.locations.map((location) => ({
      location,
      day: dueDay(now, location.timezone, MAILING_SEND_HOUR),
    }));
    const done = await this.db.mailingPass.findMany({
      where: { OR: due.map(({ location, day }) => ({ locationId: location.id, day })) },
      select: { locationId: true },
    });
    const passed = new Set(done.map((row) => row.locationId));
    const pending = due.filter(({ location }) => !passed.has(location.id));
    if (!pending.length) return;
    const [frequencyDays, options] = await Promise.all([
      this.brand.frequencyDays(brandId),
      this.promotions.options(context.locations, now),
    ]);
    const live = livePromotionSets(options);
    for (const { location, day } of pending) {
      const result: MailingPassResult = { queued: 0, skipped: 0 };
      for (const scenario of scenarios) {
        if (scenario.locationIds.length && !scenario.locationIds.includes(location.id)) continue;
        const enabledDay = scenario.enabledAt
          ? TimeUtils.zonedDateStr(scenario.enabledAt, location.timezone)
          : day;
        const window = mailingWindow(day, enabledDay);
        if (!window) continue;
        const occasions = await this.occasions(scenario, location, context, window);
        const priceRuleId = promotionForLocation(
          scenario.promotions as unknown as MailingPromotionChoice[],
          location.id,
          live,
        );
        for (const occasion of occasions) {
          const outcome = await withTransactionRetry('mailing-scenario', () =>
            this.db.$transaction((tx) =>
              this.dispatcher.dispatch(tx, {
                brandId,
                brandLocationIds: context.locations.map((item) => item.id),
                clientId: occasion.clientId,
                scenario: scenario.type,
                campaignId: null,
                occasionKey: occasion.occasionKey,
                kind: MAILING_SCENARIO_SMS_KIND[scenario.type],
                location,
                template: scenario.text ?? MAILING_SCENARIO_DEFAULT_TEXTS[scenario.type],
                service: occasion.service,
                staff: occasion.staff,
                serviceId: occasion.serviceId,
                staffId: occasion.staffId,
                priceRuleId,
                utmCampaign: mailingUtmCampaign({ scenario: scenario.type }),
                frequencyDays,
                now,
              }),
            ),
          );
          if (outcome === MailingDispatchOutcome.QUEUED) result.queued += 1;
          if (outcome === MailingDispatchOutcome.SKIPPED) result.skipped += 1;
        }
      }
      await this.finish(brandId, location, day, result);
    }
  }

  /** Occasions of the scenario at the location for the days of the window. */
  private async occasions(
    scenario: MailingScenario,
    location: MailingLocation,
    context: MailingBrandContext,
    window: { from: string; to: string },
  ): Promise<MailingOccasion[]> {
    switch (scenario.type) {
      case MailingScenarioType.REPEAT: {
        const rows = await this.visits.repeatOccasions(location.id, location.timezone, window.from, window.to);
        const items = await this.visits.visitItems(rows.map((row) => row.bookingId));
        return rows.map((row) => {
          const lines = items.get(row.bookingId) ?? [];
          const item = lines.find((entry) => entry.serviceId === row.serviceId);
          const master = lines.find((entry) => entry.staffId === row.staffId);
          return {
            clientId: row.clientId,
            occasionKey: row.bookingId,
            service: item?.serviceTitle ?? '',
            staff: master?.staffName ?? '',
            serviceId: row.serviceId,
            staffId: row.staffId,
          };
        });
      }
      case MailingScenarioType.LAPSED: {
        const days = scenario.days ?? 0;
        const rows = (
          await this.visits.lastVisitsAt(
            location.id,
            context.locations.map((item) => item.id),
            location.timezone,
            window.to,
            days,
          )
        ).filter((row) => inWindow(lapsedDueDay(row.visitDay, row.shortestIntervalDays, days), window));
        return this.withVisitNames(rows.map((row) => ({ clientId: row.clientId, bookingId: row.bookingId, occasionKey: row.bookingId })));
      }
      case MailingScenarioType.BIRTHDAY: {
        const targets = birthdayTargets(window, scenario.days ?? 0);
        const found = await Promise.all(
          targets.map(async (target) =>
            (await this.clients.birthdayClients(location.id, target.monthDays)).map((client) => ({
              clientId: client.clientId,
              occasionKey: String(target.year),
            })),
          ),
        );
        const unique = new Map(found.flat().map((item) => [`${item.clientId}:${item.occasionKey}`, item]));
        const last = await this.visits.lastVisitIds(
          [...new Set([...unique.values()].map((item) => item.clientId))],
          context.locations.map((item) => item.id),
        );
        return this.withVisitNames(
          [...unique.values()].map((item) => ({ ...item, bookingId: last.get(item.clientId) ?? null })),
        );
      }
    }
  }

  /** {service} from the first service of the visit, {staff} from its first person line (empty for a visit only on resources); the link opens the page without a choice. */
  private async withVisitNames(
    rows: readonly { clientId: string; occasionKey: string; bookingId: string | null }[],
  ): Promise<MailingOccasion[]> {
    const items = await this.visits.visitItems(
      rows.flatMap((row) => (row.bookingId ? [row.bookingId] : [])),
    );
    return rows.map((row) => {
      const lines = row.bookingId ? (items.get(row.bookingId) ?? []) : [];
      const first = lines[0];
      // `{staff}` and the repeat link: the first person; a visit only on a table has none.
      const [master] = linesOfKind(lines, StaffKind.PERSON);
      return {
        clientId: row.clientId,
        occasionKey: row.occasionKey,
        service: first?.serviceTitle ?? '',
        staff: master?.staffName ?? '',
        serviceId: null,
        staffId: null,
      };
    });
  }

  /** Stores the pass of the day; `mailing.scenario-pass-done` when it wrote anything. */
  private async finish(
    brandId: string,
    location: MailingLocation,
    day: string,
    result: MailingPassResult,
  ): Promise<void> {
    try {
      await this.db.$transaction(async (tx) => {
        await tx.mailingPass.create({
          data: { locationId: location.id, day, queued: result.queued, skipped: result.skipped },
        });
        if (result.queued + result.skipped > 0)
          await this.publisher.publish(tx, MailingScenarioPassDone, {
            brandId,
            locationId: location.id,
            actor: SYSTEM_ACTOR,
            subject: { type: AuditEntity.LOCATION, id: location.id },
            data: { locationId: location.id, date: day, ...result },
          });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION)
        return;
      throw error;
    }
    if (result.queued + result.skipped > 0)
      this.logger.log(
        `mailing pass done: locationId=${location.id} day=${day} queued=${result.queued} skipped=${result.skipped}`,
      );
  }
}
