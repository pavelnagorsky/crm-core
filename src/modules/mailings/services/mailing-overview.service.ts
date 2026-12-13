import { Injectable } from '@nestjs/common';
import { MailingScenario, MailingScenarioType, MailingSendStatus, MailingSkipReason } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { SmsLengthContextDto } from '../../client-notifications/dto/sms-length-context.dto.js';
import { ClientMailingReadService } from '../../clients/services/client-mailing-read.service.js';
import { LoyaltyAudienceFacade } from '../../loyalty/loyalty-audience.facade.js';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { MailingPromotionOption } from '../../pricing/interfaces/mailing-promotion-option.interface.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { MAILING_STATS_DAYS } from '../constants/mailing.constants.js';
import {
  MAILING_CAMPAIGN_DEFAULT_TEXT,
  MAILING_SCENARIO_DEFAULT_TEXTS,
} from '../constants/mailing-default-texts.js';
import { MailingOverviewDto } from '../dto/mailing-overview.dto.js';
import { MailingPromotionOptionDto } from '../dto/mailing-promotion-option.dto.js';
import { MailingScenarioDto } from '../dto/mailing-scenario.dto.js';
import { MailingSettingsDto } from '../dto/mailing-settings.dto.js';
import { MailingStatsDto } from '../dto/mailing-stats.dto.js';
import { MailingWarningDto } from '../dto/mailing-warning.dto.js';
import { MailingPromotionStatus } from '../enums/mailing-promotion-status.enum.js';
import { MailingWarningKind } from '../enums/mailing-warning-kind.enum.js';
import { MailingBrandContext } from '../interfaces/mailing-brand-context.interface.js';
import { MailingPromotionChoice } from '../interfaces/mailing-promotion-choice.interface.js';
import {
  birthdayPreselection,
  endedPromotionChoices,
  livePromotionSets,
} from '../rules/mailing-promotions.rules.js';
import { defaultScenarioDays } from '../rules/mailing-scenario.rules.js';
import { MAILING_SCENARIO_ORDER } from '../constants/mailing-default-texts.js';
import { MailingBrandService } from './mailing-brand.service.js';
import { MailingPromotionsService } from './mailing-promotions.service.js';
import { MailingScenariosService } from './mailing-scenarios.service.js';
import { MailingStatsService } from './mailing-stats.service.js';

const DAY_MS = 86_400_000;
const SCENARIO_TYPES: readonly MailingScenarioType[] = [
  MailingScenarioType.REPEAT,
  MailingScenarioType.LAPSED,
  MailingScenarioType.BIRTHDAY,
];

/** The «Рассылки» screen of a brand (docs/mailings-api.md, section 3.1). */
@Injectable()
export class MailingOverviewService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brand: MailingBrandService,
    private readonly scenarios: MailingScenariosService,
    private readonly promotions: MailingPromotionsService,
    private readonly stats: MailingStatsService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly catalog: ServiceCatalogFacade,
    private readonly clients: ClientMailingReadService,
    private readonly bonusPrograms: BonusProgramFacade,
    private readonly loyalty: LoyaltyAudienceFacade,
  ) {}

  async overview(brandId: string): Promise<MailingOverviewDto> {
    const now = new Date();
    const context = await this.brand.context(brandId);
    const locationIds = context.locations.map((location) => location.id);
    const [frequencyDays, rows, options, lengthContext, services, clients, program, abonements, skips] =
      await Promise.all([
        this.brand.frequencyDays(brandId),
        this.scenarios.rows(brandId),
        this.promotions.options(context.locations, now),
        this.notifications.mailingLengthContext(locationIds),
        this.catalog.intervalCoverage(locationIds),
        this.clients.coverage(brandId),
        this.bonusPrograms.find(brandId),
        this.loyalty.hasAbonementTemplates(brandId),
        this.locationSkips(brandId, now),
      ]);
    return {
      settings: MailingSettingsDto.of(frequencyDays),
      scenarios: await Promise.all(
        SCENARIO_TYPES.map((type) => this.toScenarioDto(brandId, type, rows.get(type) ?? null, options, now)),
      ),
      locations: context.locations.map((location) => ({
        id: location.id,
        name: location.name,
        timezone: location.timezone,
        currency: location.currency,
        smsReady: location.smsReady,
        bookingPage: location.page !== null,
      })),
      warnings: await this.warnings(context, rows, options, skips),
      lengthContext: SmsLengthContextDto.fromContext(lengthContext),
      defaults: { ...MAILING_SCENARIO_DEFAULT_TEXTS, CAMPAIGN: MAILING_CAMPAIGN_DEFAULT_TEXT },
      coverage: {
        servicesWithInterval: services.withInterval,
        servicesTotal: services.total,
        clientsWithBirthDate: clients.withBirthDate,
        clientsTotal: clients.total,
      },
      filters: {
        levels: program?.enabled
          ? program.levels.map((level) => ({ id: level.id, name: level.name }))
          : null,
        abonements,
      },
    };
  }

  /** One scenario as the screen shows it, with its 30-day report. */
  async scenario(brandId: string, row: MailingScenario): Promise<MailingScenarioDto> {
    const now = new Date();
    const context = await this.brand.context(brandId);
    const options = await this.promotions.options(context.locations, now);
    return this.toScenarioDto(brandId, row.type, row, options, now);
  }

  /** Live promotions of every location of the brand a link can carry. */
  async promotionOptions(brandId: string): Promise<MailingPromotionOptionDto[]> {
    const context = await this.brand.context(brandId);
    return (await this.promotions.options(context.locations, new Date())).map((option) => ({
      id: option.id,
      locationId: option.locationId,
      name: option.name,
      publicName: option.publicName,
      promoCode: option.promoCode,
      birthday: option.birthday,
      status: option.status as unknown as MailingPromotionStatus,
    }));
  }

  private async toScenarioDto(
    brandId: string,
    type: MailingScenarioType,
    row: MailingScenario | null,
    options: readonly MailingPromotionOption[],
    now: Date,
  ): Promise<MailingScenarioDto> {
    const stored = (row?.promotions ?? []) as unknown as MailingPromotionChoice[];
    const preselect =
      type === MailingScenarioType.BIRTHDAY && (!row || (!stored.length && row.enabledAt === null));
    const stats = await this.stats.stats(
      brandId,
      { scenario: type, sendAt: { gte: new Date(now.getTime() - MAILING_STATS_DAYS * DAY_MS) } },
      now,
    );
    return {
      type,
      enabled: row?.enabled ?? false,
      enabledAt: row?.enabledAt?.toISOString() ?? null,
      text: row?.text ?? null,
      days: row ? row.days : defaultScenarioDays(type),
      locationIds: row?.locationIds ?? [],
      promotions: preselect ? birthdayPreselection(options) : stored,
      stats: MailingStatsDto.fromStats(stats),
    };
  }

  private async warnings(
    context: MailingBrandContext,
    rows: ReadonlyMap<MailingScenarioType, MailingScenario>,
    options: readonly MailingPromotionOption[],
    skips: ReadonlyMap<string, number>,
  ): Promise<MailingWarningDto[]> {
    const result: MailingWarningDto[] = [];
    const live = livePromotionSets(options);
    const name = new Map(context.locations.map((location) => [location.id, location.name]));
    for (const location of context.locations) {
      const missing = (kind: MailingWarningKind, reason: MailingSkipReason) =>
        result.push({
          kind,
          locationId: location.id,
          locationName: location.name,
          scenario: null,
          promotionName: null,
          skipped30d: skips.get(`${location.id}:${reason}`) ?? 0,
        });
      if (!location.smsReady)
        missing(MailingWarningKind.NO_SMS_SERVICE, MailingSkipReason.NO_SMS_SERVICE);
      if (!location.page)
        missing(MailingWarningKind.NO_BOOKING_PAGE, MailingSkipReason.NO_BOOKING_PAGE);
    }
    const ended = MAILING_SCENARIO_ORDER.flatMap((type) => {
      const row = rows.get(type);
      if (!row?.enabled) return [];
      const choices = row.promotions as unknown as MailingPromotionChoice[];
      return endedPromotionChoices(choices, live)
        .filter((choice) => name.has(choice.locationId))
        .map((choice) => ({ type, choice }));
    });
    const promotionNames = await this.promotions.names(ended.map(({ choice }) => choice));
    for (const { type, choice } of ended)
      result.push({
        kind: MailingWarningKind.PROMOTION_ENDED,
        locationId: choice.locationId,
        locationName: name.get(choice.locationId)!,
        scenario: type,
        promotionName: promotionNames.get(choice.priceRuleId) ?? null,
        skipped30d: 0,
      });
    return result;
  }

  /** Skips of the last 30 days by `<locationId>:<reason>`. */
  private async locationSkips(brandId: string, now: Date): Promise<Map<string, number>> {
    const rows = await this.db.mailingSend.groupBy({
      by: ['locationId', 'skipReason'],
      where: {
        brandId,
        status: MailingSendStatus.SKIPPED,
        skipReason: { in: [MailingSkipReason.NO_SMS_SERVICE, MailingSkipReason.NO_BOOKING_PAGE] },
        sendAt: { gte: new Date(now.getTime() - MAILING_STATS_DAYS * DAY_MS) },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [`${row.locationId}:${row.skipReason}`, row._count._all]));
  }
}
