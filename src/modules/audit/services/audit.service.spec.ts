import { AuditEntity, AuditEvent } from '@prisma/client';
import { AuditActionType } from '../enums/audit-action-type.enum.js';
import { AuditActorRole } from '../enums/audit-actor-role.enum.js';
import { AuditService } from './audit.service.js';

describe('AuditService lifecycle persistence', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());
  it.each([
    {
      entityType: AuditEntity.BRAND,
      eventType: AuditEvent.BRAND_CREATED,
      actionType: AuditActionType.CREATE,
    },
    {
      entityType: AuditEntity.BRAND,
      eventType: AuditEvent.BRAND_DELETED,
      actionType: AuditActionType.DELETE,
    },
    {
      entityType: AuditEntity.LOCATION,
      eventType: AuditEvent.LOCATION_CREATED,
      actionType: AuditActionType.CREATE,
    },
    {
      entityType: AuditEntity.LOCATION,
      eventType: AuditEvent.LOCATION_DELETED,
      actionType: AuditActionType.DELETE,
    },
  ])(
    'records $eventType in the caller transaction',
    async ({ entityType, eventType, actionType }) => {
      const create = vi.fn();
      const service = new AuditService(testDb(), {} as never);
      const locationId =
        entityType === AuditEntity.LOCATION ? 'location-1' : undefined;
      const occurredAt = new Date();
      await inTransaction({ auditLog: { create } }, () =>
        service.record({
          brandId: 'brand-1',
          locationId,
          entityType,
          entityId: locationId ?? 'brand-1',
          eventType,
          actionType,
          occurredAt,
          actor: { id: 'user-1', name: 'Anna', role: AuditActorRole.OWNER },
          payload: { name: 'Studio' },
        }),
      );
      expect(create).toHaveBeenCalledWith({
        data: {
          brandId: 'brand-1',
          locationId: locationId ?? null,
          entityType,
          entityId: locationId ?? 'brand-1',
          eventType,
          actionType,
          occurredAt,
          actorId: 'user-1',
          actorName: 'Anna',
          actorRole: AuditActorRole.OWNER,
          payload: { name: 'Studio' },
        },
      });
    },
  );

  it('logs access changes as staged inside the caller transaction', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'audit-1' });
    const service = new AuditService(testDb(), {} as never);
    await inTransaction({ auditLog: { create } }, () =>
      service.recordAccessChange(
        {
          id: 'audit-1',
          brandId: 'brand-1',
          locationId: null,
          actorId: 'user-1',
          action: 'GRANT',
          targetId: 'user-2',
          payload: { email: 'private@example.com' },
          createdAt: new Date(),
        },
        { id: 'user-1', name: 'private name', role: AuditActorRole.OWNER },
      ),
    );

    expect(Logger.prototype.log).toHaveBeenCalledWith(
      'audit staged: event=ACCESS_CHANGED action=GRANT entityId=user-2 brandId=brand-1 locationId=- actorId=user-1 auditId=audit-1',
    );
  });
});
import { Logger } from '@nestjs/common';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
