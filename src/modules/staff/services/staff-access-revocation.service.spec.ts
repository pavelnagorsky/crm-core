import { BusinessRole, StaffStatus, UserRole } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AccessService } from '../../access/services/access.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { StaffService } from './staff.service.js';
import { createBillingFacadeStub } from '../../billing/testing/billing-facade.stub.js';
import { StaffSeatsService } from './staff-seats.service.js';

describe('Staff access revocation transaction', () => {
  const staff = {
    id: 'staff-1',
    userId: 'user-1',
    locationId: 'location-1',
    status: StaffStatus.ACTIVE,
  };
  const tx = {
    staff: {
      findUniqueOrThrow: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    staffShift: { deleteMany: vi.fn() },
    locationMembership: { deleteMany: vi.fn() },
    accessInvitation: { updateMany: vi.fn() },
  };
  const db = {
    staff: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  };
  const access = {
    lockBrand: vi.fn(),
    revokeStaffAccess: vi.fn(),
    invalidateUsers: vi.fn(),
  };
  const events = { publish: vi.fn() };
  const service = new StaffService(
    testDb(db),
    events as never,
    { findById: vi.fn().mockResolvedValue({ brandId: 'brand-1' }) } as never,
    access as never,
    { findById: vi.fn().mockResolvedValue({ role: UserRole.USER }) } as never,
    { invalidate: vi.fn() } as never,
    new StaffSeatsService(testDb(), createBillingFacadeStub()),
  );
  const actor = { id: 'owner-1', name: 'Owner', role: AuditActorRole.OWNER };
  let transactionActive: boolean;
  let transactionCompleted: boolean;

  beforeEach(() => {
    vi.clearAllMocks();
    transactionActive = false;
    transactionCompleted = false;
    db.staff.findFirst.mockResolvedValue(staff);
    tx.staff.findUniqueOrThrow.mockResolvedValue(staff);
    access.revokeStaffAccess.mockResolvedValue(true);
    db.$transaction.mockImplementation(async (operation) => {
      transactionActive = true;
      try {
        const result = await operation(tx);
        transactionCompleted = true;
        return result;
      } finally {
        transactionActive = false;
      }
    });
    // The cached access is dropped after the commit, not inside the transaction.
    access.invalidateUsers.mockImplementation(async () => {
      expect(transactionActive).toBe(false);
      expect(transactionCompleted).toBe(true);
    });
  });

  const revoke = (operation: 'deactivate' | 'delete') =>
    operation === 'deactivate'
      ? service.changeStatus(
          'location-1',
          'staff-1',
          { status: StaffStatus.INACTIVE },
          actor,
        )
      : service.delete('location-1', 'staff-1', actor);

  it.each(['deactivate', 'delete'] as const)(
    'invalidates the cached access of the user after the transaction that %ss the profile',
    async (operation) => {
      await revoke(operation);

      expect(access.revokeStaffAccess).toHaveBeenCalledWith(
        'brand-1',
        'location-1',
        'staff-1',
        'user-1',
        actor.id,
      );
      expect(access.invalidateUsers).toHaveBeenCalledExactlyOnceWith([
        'user-1',
      ]);
      expect(transactionCompleted).toBe(true);
      if (operation === 'delete')
        expect(events.publish).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'staff.deleted' }),
          expect.objectContaining({
            locationId: 'location-1',
            actor,
            audit: expect.objectContaining({
              eventType: 'STAFF_DELETED',
              entityId: 'staff-1',
            }),
          }),
        );
    },
  );

  it.each(['deactivate', 'delete'] as const)(
    'keeps the cached access when the %s transaction fails',
    async (operation) => {
      const failure = new Error('Access revoke failed');
      access.revokeStaffAccess.mockRejectedValue(failure);

      await expect(revoke(operation)).rejects.toBe(failure);

      expect(access.invalidateUsers).not.toHaveBeenCalled();
      expect(transactionCompleted).toBe(false);
      expect(events.publish).not.toHaveBeenCalled();
    },
  );

  it('releases the binding and invalidates the cached access even when deactivation revokes no STAFF membership', async () => {
    access.revokeStaffAccess.mockResolvedValue(false);

    await revoke('deactivate');

    expect(tx.staff.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { locationId: 'location-1', userId: 'user-1' },
      data: { userId: null },
    });
    expect(access.invalidateUsers).toHaveBeenCalledExactlyOnceWith(['user-1']);
    expect(transactionCompleted).toBe(true);
  });

  it.each([BusinessRole.MANAGER, BusinessRole.OWNER])(
    'releases the binding on deactivation while preserving local %s access',
    async (role) => {
      const membership = { locationId: 'location-1', userId: 'user-1', role };
      let memberships = [membership];
      const accessService = new AccessService(
        testDb(),
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      vi.spyOn(accessService, 'lockBrand').mockResolvedValue(undefined);
      vi.spyOn(accessService, 'recordChange').mockResolvedValue({} as never);
      access.revokeStaffAccess.mockImplementationOnce(
        accessService.revokeStaffAccess.bind(accessService),
      );
      tx.locationMembership.deleteMany.mockImplementationOnce(({ where }) => {
        const previousCount = memberships.length;
        memberships = memberships.filter(
          (item) =>
            item.locationId !== where.locationId ||
            item.userId !== where.userId ||
            item.role !== where.role,
        );
        return { count: previousCount - memberships.length };
      });

      await revoke('deactivate');

      expect(memberships).toEqual([membership]);
      expect(tx.staff.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: { locationId: 'location-1', userId: 'user-1' },
        data: { userId: null },
      });
      expect(tx.accessInvitation.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: {
          brandId: 'brand-1',
          acceptedAt: null,
          revokedAt: null,
          grants: { some: { staffId: 'staff-1' } },
        },
        data: { revokedAt: expect.any(Date) },
      });
      expect(access.invalidateUsers).toHaveBeenCalledExactlyOnceWith([
        'user-1',
      ]);
      expect(transactionCompleted).toBe(true);
    },
  );

  it('does not invalidate any access when deactivating an unbound profile', async () => {
    tx.staff.findUniqueOrThrow.mockResolvedValue({ ...staff, userId: null });
    access.revokeStaffAccess.mockResolvedValue(false);

    await revoke('deactivate');

    expect(tx.staff.updateMany).not.toHaveBeenCalled();
    expect(access.invalidateUsers).not.toHaveBeenCalled();
    expect(transactionCompleted).toBe(true);
  });
});
