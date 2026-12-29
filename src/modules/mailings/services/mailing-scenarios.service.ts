import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { MailingScenario, MailingScenarioType, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { SmsTextFamily } from '../../client-notifications/enums/sms-text-family.enum.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { MailingPromotionOption } from '../../pricing/interfaces/mailing-promotion-option.interface.js';
import { MAILING_SETTINGS_LOCK } from '../constants/mailing.constants.js';
import { UpdateMailingScenarioDto } from '../dto/update-mailing-scenario.dto.js';
import { MailingScenarioChanged } from '../events/mailing.events.js';
import {
  MAILING_SCENARIO_AUDIT_FIELDS,
  MailingScenarioAuditShape,
} from '../fields/mailing-scenario.fields.js';
import { MailingBrandContext } from '../interfaces/mailing-brand-context.interface.js';
import { MailingPromotionChoice } from '../interfaces/mailing-promotion-choice.interface.js';
import { livePromotionSets, promotionChoicesValid } from '../rules/mailing-promotions.rules.js';
import {
  defaultScenarioDays,
  scenarioDaysValid,
  storedScenarioText,
} from '../rules/mailing-scenario.rules.js';
import { MailingBrandService } from './mailing-brand.service.js';
import { MailingPromotionsService } from './mailing-promotions.service.js';

/** The three scenarios of a brand (docs/mailings-api.md, section 3.3). */
@Injectable()
export class MailingScenariosService {
  private readonly logger = new Logger(MailingScenariosService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly brand: MailingBrandService,
    private readonly promotions: MailingPromotionsService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** Stored scenarios of the brand by type; a scenario never saved is absent. */
  async rows(brandId: string): Promise<Map<MailingScenarioType, MailingScenario>> {
    const rows = await this.db.mailingScenario.findMany({ where: { brandId } });
    return new Map(rows.map((row) => [row.type, row]));
  }

  /**
   * Saves a scenario. `enabledAt` moves to now when it is turned on; turning it off keeps it.
   * The text equal to the default one is stored as null.
   */
  async update(
    brandId: string,
    type: MailingScenarioType,
    dto: UpdateMailingScenarioDto,
    actor: AuditActor,
  ): Promise<MailingScenario> {
    const context = await this.brand.context(brandId);
    const days = dto.days ?? null;
    if (!scenarioDaysValid(type, days))
      throw this.invalid('days', type === MailingScenarioType.REPEAT ? 'days must be null' : 'days is out of range');
    const known = new Set(context.locations.map((location) => location.id));
    if (dto.locationIds.some((id) => !known.has(id)))
      throw this.invalid('locationIds', 'a location is not of the brand');
    if (dto.text !== null && dto.text !== undefined)
      this.notifications.assertMailingText(
        dto.text,
        SmsTextFamily.MAILING,
        await this.notifications.mailingLengthContext([...known]),
        'text',
      );
    const now = new Date();
    const options = await this.promotions.options(context.locations, now);
    if (!promotionChoicesValid(dto.promotions, livePromotionSets(options)))
      throw new AppException(ErrorCode.MAILING_PROMOTION_INVALID, HttpStatus.BAD_REQUEST);

    const text = storedScenarioText(type, dto.text ?? null);
    const locationIds = [...new Set(dto.locationIds)];
    const promotions = dto.promotions.map(({ locationId, priceRuleId }) => ({ locationId, priceRuleId }));
    const { row, changed } = await this.db.$transaction(async () => {
      await AdvisoryLock.xact(MAILING_SETTINGS_LOCK, brandId);
      const before = await this.db.mailingScenario.findUnique({
        where: { brandId_type: { brandId, type } },
      });
      const enabledAt =
        dto.enabled && !before?.enabled ? now : (before?.enabledAt ?? null);
      const data = {
        enabled: dto.enabled,
        enabledAt,
        text,
        days,
        locationIds,
        promotions: promotions as unknown as Prisma.InputJsonValue,
      };
      const saved = await this.db.mailingScenario.upsert({
        where: { brandId_type: { brandId, type } },
        create: { brandId, type, ...data },
        update: data,
      });
      const changes = diffFields(
        this.auditShape(before, type, context, options),
        this.auditShape(saved, type, context, options),
        MAILING_SCENARIO_AUDIT_FIELDS,
      );
      if (changes.length)
        await this.publisher.publish(MailingScenarioChanged, {
          brandId,
          actor,
          subject: { type: AuditEntity.MAILING_SCENARIO, id: saved.id },
          data: { scenario: type, enabled: saved.enabled },
          audit: {
            entityType: AuditEntity.MAILING_SCENARIO,
            entityId: saved.id,
            eventType: AuditEvent.MAILING_SCENARIO_UPDATED,
            actionType: AuditActionType.MODIFY,
            payload: { scenario: type, changes },
          },
        });
      return { row: saved, changed: changes.length > 0 };
    });
    if (changed)
      this.logger.log(`mailing scenario updated: brandId=${brandId} type=${type} enabled=${row.enabled}`);
    return row;
  }

  private auditShape(
    row: MailingScenario | null,
    type: MailingScenarioType,
    context: MailingBrandContext,
    options: readonly MailingPromotionOption[],
  ): MailingScenarioAuditShape {
    const locationName = new Map(context.locations.map((location) => [location.id, location.name]));
    const promotionName = new Map(options.map((option) => [option.id, option.name]));
    const choices = (row?.promotions ?? []) as unknown as MailingPromotionChoice[];
    return {
      enabled: row?.enabled ?? false,
      scenarioText: row?.text ?? null,
      scenarioDays: row ? row.days : defaultScenarioDays(type),
      scenarioLocations: row?.locationIds.length
        ? row.locationIds.map((id) => locationName.get(id) ?? '').filter(Boolean).join(', ')
        : 'Все филиалы',
      scenarioPromotions: choices
        .map(
          (choice) =>
            `${locationName.get(choice.locationId) ?? ''}: «${promotionName.get(choice.priceRuleId) ?? 'акция'}»`,
        )
        .join('; '),
    };
  }

  private invalid(field: string, error: string): AppException {
    return new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [{ field, error }]);
  }
}
