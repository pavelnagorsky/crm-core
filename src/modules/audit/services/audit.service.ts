import { Injectable, Logger } from '@nestjs/common';
import { AuditLog, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import {
  activeBrandSql,
  activeLocationSql,
} from '../../../shared/database/fragments/active-business.sql.js';
import { CountRow } from '../../../shared/database/pagination/interfaces/count-row.interface.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { AuditHistoryRequestDto } from '../dto/audit-history-request.dto.js';
import { AuditLogItemDto } from '../dto/audit-log-item.dto.js';
import type { AuditLogEvent } from '../interfaces/audit-log-event.interface.js';
import { AuditRenderer } from '../rendering/audit.renderer.js';
import { AccessChangeAuditInput } from '../interfaces/access-change-audit-input.interface.js';
import { AuditActor } from '../interfaces/audit-actor.interface.js';
import type { AuditLogWithTimezone } from '../interfaces/audit-log-with-timezone.interface.js';
import { auditSnapshot } from '../utils/audit-snapshot.js';

@Injectable()
export class AuditService {
  /** An audit entry of a domain event, in the transaction of the change it describes. */
  record(
    entry: Omit<AuditLogEvent, 'brandId'> & { brandId: string },
  ): Promise<AuditLog> {
    requireTransaction();
    return this.db.auditLog.create({
      data: {
        brandId: entry.brandId,
        locationId: entry.locationId ?? null,
        entityType: entry.entityType,
        entityId: entry.entityId,
        eventType: entry.eventType,
        actionType: entry.actionType,
        occurredAt: entry.occurredAt,
        actorId: entry.actor.id ?? null,
        actorName: entry.actor.name,
        actorRole: entry.actor.role,
        payload: entry.payload as object,
      },
    });
  }

  async recordAccessChange(
    change: AccessChangeAuditInput,
    actor: AuditActor,
  ): Promise<AuditLog> {
    requireTransaction();
    const details =
      change.payload &&
      typeof change.payload === 'object' &&
      !Array.isArray(change.payload)
        ? change.payload
        : {};
    const snapshotSource: Prisma.JsonObject = {
      targetId: change.targetId,
      ...details,
    };
    const log = await this.db.auditLog.create({
      data: {
        id: change.id,
        brandId: change.brandId,
        locationId: change.locationId,
        entityType: 'ACCESS',
        entityId: change.targetId ?? change.brandId,
        eventType: 'ACCESS_CHANGED',
        actionType: 'ACTION',
        occurredAt: change.createdAt,
        actorId: actor.id ?? null,
        actorName: actor.name,
        actorRole: actor.role,
        payload: {
          title: change.action,
          changes: Object.entries(
            auditSnapshot(snapshotSource, Object.keys(snapshotSource)),
          ).map(([field, value]) => ({ field, from: '—', to: value ?? '—' })),
        },
      },
    });
    this.logger.log(
      `audit staged: event=ACCESS_CHANGED action=${change.action} entityId=${change.targetId ?? change.brandId} brandId=${change.brandId} locationId=${change.locationId ?? '-'} actorId=${actor.id ?? 'system'} auditId=${change.id}`,
    );
    return log;
  }

  private readonly logger = new Logger(AuditService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly renderer: AuditRenderer,
  ) {}

  async getBrandHistory(
    brandId: string,
    dto: AuditHistoryRequestDto,
  ): Promise<PaginatedResult<AuditLogItemDto>> {
    return this.getHistory(
      Prisma.sql`audit."brandId" = ${brandId} AND ${activeBrandSql(Prisma.sql`audit."brandId"`)}`,
      dto,
    );
  }

  async getLocationHistory(
    locationId: string,
    dto: AuditHistoryRequestDto,
  ): Promise<PaginatedResult<AuditLogItemDto>> {
    return this.getHistory(
      Prisma.sql`audit."locationId" = ${locationId} AND ${activeLocationSql(Prisma.sql`audit."locationId"`)}`,
      dto,
    );
  }

  private async getHistory(
    scope: Prisma.Sql,
    dto: AuditHistoryRequestDto,
  ): Promise<PaginatedResult<AuditLogItemDto>> {
    const conditions = [scope];
    if (dto.entityType)
      conditions.push(Prisma.sql`audit."entityType"::text = ${dto.entityType}`);
    if (dto.entityId)
      conditions.push(Prisma.sql`audit."entityId" = ${dto.entityId}`);
    const where = Prisma.join(conditions, ' AND ');
    const [logs, [count]] = await this.db.$transaction([
      this.db.$queryRaw<
        AuditLogWithTimezone[]
      >`SELECT audit.*, location."timezone" FROM "AuditLog" audit
        LEFT JOIN "Location" location ON location."id" = audit."locationId"
        WHERE ${where}
        ORDER BY audit."occurredAt" DESC, audit."id" DESC
        LIMIT ${dto.pageSize} OFFSET ${(dto.page - 1) * dto.pageSize}`,
      this.db.$queryRaw<
        CountRow[]
      >`SELECT COUNT(*) AS "totalItems" FROM "AuditLog" audit WHERE ${where}`,
    ]);

    const items = logs.map((log) =>
      AuditLogItemDto.fromEntity(
        log,
        this.renderer.render(log, dto.lang, log.timezone),
        this.renderer.eventTitle(log.eventType, dto.lang, log.payload),
      ),
    );

    return { items, totalItems: Number(count.totalItems) };
  }
}
