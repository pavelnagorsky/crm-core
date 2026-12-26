import { HttpStatus, Injectable } from '@nestjs/common';
import { ClientBotSettings, ClientBotStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { FilesService } from '../../files/services/files.service.js';
import { LocationService } from '../../location/services/location.service.js';
import {
  LOGO_MAX_BYTES,
  LOGO_MIME_TYPES,
} from '../constants/client-bot.constants.js';
import { ClientBotSettingsUpdated } from '../events/client-bot.events.js';
import { CLIENT_BOT_AUDIT_FIELDS } from '../fields/client-bot.fields.js';
import { ClientBotSettingsChange } from '../interfaces/client-bot-settings-change.interface.js';
import { ClientBotSettingsView } from '../interfaces/client-bot-settings-view.interface.js';
import { ClientBotSetupJobs } from './client-bot-setup-jobs.service.js';

const DEFAULTS: Omit<ClientBotSettings, 'brandId' | 'updatedAt'> = {
  greeting: null,
  about: null,
  logoFileId: null,
  aiEnabled: true,
  guestCapOff: false,
};

/** What the owner sets for the bot. Lives longer than a bot, and may be set before the first one. */
@Injectable()
export class ClientBotSettingsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly files: FilesService,
    private readonly setup: ClientBotSetupJobs,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async of(brandId: string): Promise<typeof DEFAULTS> {
    return (
      (await this.db.clientBotSettings.findUnique({ where: { brandId } })) ??
      DEFAULTS
    );
  }

  async view(brandId: string): Promise<ClientBotSettingsView> {
    const [settings, locations, closed] = await Promise.all([
      this.db.clientBotSettings.findUnique({
        where: { brandId },
        include: { logoFile: true },
      }),
      this.locations.listByBrand(brandId),
      this.closedLocations(brandId),
    ]);
    return {
      ...(settings ?? { ...DEFAULTS, logoFile: null }),
      locations: locations.map(({ id, name, addressLine }) => ({
        id,
        name,
        address: addressLine,
        enabled: !closed.has(id),
      })),
    };
  }

  /** Active locations of the brand the owner has not taken out of the bot. */
  async openLocationIds(brandId: string): Promise<string[]> {
    const [locations, closed] = await Promise.all([
      this.locations.listByBrand(brandId),
      this.closedLocations(brandId),
    ]);
    return locations.flatMap(({ id }) => (closed.has(id) ? [] : [id]));
  }

  async save(
    brandId: string,
    { locationIds, ...change }: ClientBotSettingsChange,
    actor: AuditActor,
  ): Promise<void> {
    if (change.logoFileId) await this.assertLogo(brandId, change.logoFileId);
    await this.db.$transaction(async (tx) => {
      await AdvisoryLock.xact(tx, 'client-bot', brandId);
      const old =
        (await tx.clientBotSettings.findUnique({ where: { brandId } })) ??
        DEFAULTS;
      const saved = await tx.clientBotSettings.upsert({
        where: { brandId },
        create: { brandId, ...change },
        update: change,
      });
      const locations = await this.saveLocations(brandId, locationIds, tx);
      const changes = [
        ...diffFields(old, saved, CLIENT_BOT_AUDIT_FIELDS),
        ...locations,
      ];
      if (!changes.length) return;
      await this.publisher.publish(tx, ClientBotSettingsUpdated, {
        brandId,
        actor,
        subject: { type: AuditEntity.CLIENT_BOT, id: brandId },
        data: { brandId },
        audit: {
          entityType: AuditEntity.CLIENT_BOT,
          entityId: brandId,
          eventType: AuditEvent.CLIENT_BOT_SETTINGS_UPDATED,
          actionType: AuditActionType.MODIFY,
          payload: { changes },
        },
      });
      if (old.logoFileId !== saved.logoFileId) await this.redraw(brandId, tx);
    });
  }

  /** The look has changed: every bot of the brand gets it. */
  async redraw(
    brandId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<void> {
    const bots = await db.clientBot.findMany({
      where: { brandId, status: { not: ClientBotStatus.REPLACED } },
      select: { id: true },
    });
    for (const { id } of bots)
      await this.setup.send(
        { botId: id, task: 'setup' },
        db === this.db ? undefined : db,
      );
  }

  private async saveLocations(
    brandId: string,
    locationIds: string[],
    tx: Prisma.TransactionClient,
  ) {
    const all = await this.locations.listByBrand(brandId, tx);
    const closed = await this.closedLocations(brandId, tx);
    const wanted = new Set(locationIds);
    const isOpen = (id: string) => !closed.has(id);
    const changed = all.filter(({ id }) => isOpen(id) !== wanted.has(id));
    for (const { id } of changed)
      await tx.clientBotLocation.upsert({
        where: { locationId: id },
        create: { locationId: id, enabled: wanted.has(id) },
        update: { enabled: wanted.has(id) },
      });
    if (!changed.length) return [];
    const names = (isIn: (id: string) => boolean) =>
      all.flatMap(({ id, name }) => (isIn(id) ? [name] : [])).join(', ');
    return [
      {
        field: 'clientBotLocations',
        from: names(isOpen),
        to: names((id) => wanted.has(id)),
      },
    ];
  }

  private async closedLocations(
    brandId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<Set<string>> {
    const rows = await db.clientBotLocation.findMany({
      where: { enabled: false, location: { brandId } },
      select: { locationId: true },
    });
    return new Set(rows.map(({ locationId }) => locationId));
  }

  private async assertLogo(brandId: string, fileId: string): Promise<void> {
    const file = await this.files.findInBrand(brandId, fileId);
    if (
      file.fileSizeBytes > LOGO_MAX_BYTES ||
      !LOGO_MIME_TYPES.includes(file.mimeType)
    )
      throw new AppException(
        ErrorCode.CLIENT_BOT_LOGO_INVALID,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
  }
}
