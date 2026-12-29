import { BusinessRole } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { InvitationAccepted } from '../events/access.events.js';
import { PermissionCalculator } from '../calculators/permission.calculator.js';
import { AccessAdministrationService } from './access-administration.service.js';

describe('Accepting an invitation', () => {
  const tx = { accessInvitation: { update: vi.fn() } };
  const access = { recordChange: vi.fn() };
  const publisher = { publish: vi.fn() };
  const users = { findById: vi.fn() };
  const service = new AccessAdministrationService(
    testDb(),
    access as never,
    new PermissionCalculator(),
    {} as never,
    publisher as never,
    users as never,
  );

  const invitation = (
    grants: { locationId: string | null; role: BusinessRole }[],
  ) => ({
    id: 'invitation-1',
    brandId: 'brand-1',
    issuerId: 'owner-1',
    grants: grants.map((grant, index) => ({
      id: `grant-${index}`,
      invitationId: 'invitation-1',
      scopeId: grant.locationId ?? 'brand-1',
      staffId: null,
      ...grant,
    })),
  });

  beforeEach(() => {
    vi.resetAllMocks();
    users.findById.mockResolvedValue({
      id: 'user-1',
      firstName: 'Мария',
      lastName: 'Иванова',
      email: 'maria@example.com',
    });
  });

  it('publishes one event per invited location in the accepting transaction', async () => {
    tx.accessInvitation.update.mockResolvedValue(
      invitation([
        { locationId: 'loc-1', role: BusinessRole.STAFF },
        { locationId: 'loc-2', role: BusinessRole.MANAGER },
      ]),
    );

    await inTransaction(tx, () =>
      service.markAccepted('brand-1', 'invitation-1', 'user-1'),
    );

    expect(users.findById).toHaveBeenCalledWith('user-1');
    expect(publisher.publish).toHaveBeenCalledTimes(2);
    expect(publisher.publish).toHaveBeenNthCalledWith(1, InvitationAccepted, {
      brandId: 'brand-1',
      locationId: 'loc-1',
      actor: {
        id: 'user-1',
        name: 'Мария Иванова',
        role: AuditActorRole.STAFF,
      },
      subject: { type: 'ACCESS', id: 'invitation-1' },
      data: {
        invitationId: 'invitation-1',
        userId: 'user-1',
        invitedByUserId: 'owner-1',
        name: 'Мария Иванова',
        roleTitle: 'Сотрудник',
      },
    });
    expect(publisher.publish.mock.calls[1][1]).toMatchObject({
      locationId: 'loc-2',
      data: { roleTitle: 'Администратор' },
    });
  });

  it('publishes one brand-wide event for brand access', async () => {
    tx.accessInvitation.update.mockResolvedValue(
      invitation([
        { locationId: null, role: BusinessRole.OWNER },
        { locationId: 'loc-1', role: BusinessRole.MANAGER },
      ]),
    );
    users.findById.mockResolvedValue({
      id: 'user-1',
      firstName: null,
      lastName: null,
      email: 'maria@example.com',
    });

    await inTransaction(tx, () =>
      service.markAccepted('brand-1', 'invitation-1', 'user-1'),
    );

    expect(publisher.publish).toHaveBeenCalledTimes(1);
    expect(publisher.publish.mock.calls[0][1]).toMatchObject({
      brandId: 'brand-1',
      locationId: null,
      actor: { role: AuditActorRole.OWNER, name: 'maria@example.com' },
      data: { name: 'maria@example.com', roleTitle: 'Владелец' },
    });
  });
});
