import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { MAILING_SETTINGS_LOCK } from '../constants/mailing.constants.js';
import { MailingSettingsChanged } from '../events/mailing.events.js';
import { MailingBrandService } from './mailing-brand.service.js';

/** «Не чаще раза в N дней» of the brand (docs/mailings-api.md, section 3.2). */
@Injectable()
export class MailingSettingsService {
  private readonly logger = new Logger(MailingSettingsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly brand: MailingBrandService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async update(brandId: string, frequencyDays: number, actor: AuditActor): Promise<number> {
    const changed = await this.db.$transaction(async () => {
      await AdvisoryLock.xact(MAILING_SETTINGS_LOCK, brandId);
      const before = await this.brand.frequencyDays(brandId);
      if (before === frequencyDays) return false;
      await this.db.mailingSettings.upsert({
        where: { brandId },
        create: { brandId, frequencyDays },
        update: { frequencyDays },
      });
      await this.publisher.publish(MailingSettingsChanged, {
        brandId,
        actor,
        subject: { type: AuditEntity.MAILING_SETTINGS, id: brandId },
        data: { frequencyDays },
        audit: {
          entityType: AuditEntity.MAILING_SETTINGS,
          entityId: brandId,
          eventType: AuditEvent.MAILING_SETTINGS_UPDATED,
          actionType: AuditActionType.MODIFY,
          payload: {
            changes: diffFields({ frequencyDays: before }, { frequencyDays }, [
              { key: 'frequencyDays' },
            ]),
          },
        },
      });
      return true;
    });
    if (changed)
      this.logger.log(`mailing settings updated: brandId=${brandId} frequencyDays=${frequencyDays}`);
    return frequencyDays;
  }
}
