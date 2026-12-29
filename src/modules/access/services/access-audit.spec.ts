import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AccessService } from './access.service.js';
import { AuditService } from '../../audit/services/audit.service.js';

describe('Access changes in the shared audit', () => {
  const tx = {
    accessState: { update: vi.fn() },
    accessAudit: { create: vi.fn() },
    auditLog: { create: vi.fn() },
    brandMembership: { findUnique: vi.fn() },
  };
  const users = { findById: vi.fn() };
  const service = new AccessService(
    testDb(),
    {} as never,
    new AuditService(testDb(), {} as never),
    users as never,
    {} as never,
  );
  const change = {
    id: 'access-change',
    brandId: 'brand',
    locationId: 'location',
    actorId: 'owner',
    action: 'MEMBERSHIP_CHANGED',
    targetId: 'membership',
    payload: { previousRole: 'STAFF', role: 'MANAGER', userId: 'member' },
    createdAt: new Date(),
  };
  beforeEach(() => {
    vi.resetAllMocks();
    tx.accessAudit.create.mockResolvedValue(change);
    tx.brandMembership.findUnique.mockResolvedValue({ role: 'OWNER' });
    users.findById.mockResolvedValue({
      firstName: 'Anna',
      lastName: 'Owner',
      role: 'USER',
    });
  });

  it('writes both journals using the same transaction and a stable event ID', async () => {
    await inTransaction(tx, () =>
      service.recordChange(
        'brand',
        'owner',
        change.action,
        change.targetId,
        change.payload,
        'location',
      ),
    );
    expect(users.findById).toHaveBeenCalledWith('owner');
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: change.id,
        brandId: 'brand',
        locationId: 'location',
        entityType: 'ACCESS',
        entityId: 'membership',
        eventType: 'ACCESS_CHANGED',
        actorId: 'owner',
        actorName: 'Anna Owner',
        actorRole: 'OWNER',
        occurredAt: change.createdAt,
        payload: expect.objectContaining({
          title: 'MEMBERSHIP_CHANGED',
          changes: expect.arrayContaining([
            expect.objectContaining({ field: 'previousRole', to: 'STAFF' }),
            expect.objectContaining({ field: 'role', to: 'MANAGER' }),
          ]),
        }),
      }),
    });
  });

  it('propagates an audit insert failure to the calling transaction', async () => {
    tx.auditLog.create.mockRejectedValue(new Error('Audit insert failed'));
    await expect(
      inTransaction(tx, () =>
        service.recordChange(
          'brand',
          'owner',
          change.action,
          change.targetId,
          change.payload,
        ),
      ),
    ).rejects.toThrow('Audit insert failed');
  });
});
