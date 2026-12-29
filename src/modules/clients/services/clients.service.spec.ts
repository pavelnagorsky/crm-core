import { Client } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { ClientImportRow } from '../import/interfaces/client-import-row.interface.js';
import { ClientsService } from './clients.service.js';

const actor: AuditActor = {
  id: 'user-1',
  name: 'Ольга',
  role: AuditActorRole.OWNER,
};

/** Runs a transaction callback on the given transaction client. */
const runIn =
  (tx: object) =>
  (work: unknown): unknown =>
    typeof work === 'function' ? work(tx) : Promise.all(work as unknown[]);

const row: ClientImportRow = {
  firstName: 'Анна',
  lastName: 'Иванова',
  phone: '+375291112233',
  email: null,
  birthDate: null,
  gender: null,
  notes: null,
  servicesDiscountPercent: null,
  productsDiscountPercent: null,
};

describe('ClientsService automatic booking registration', () => {
  it('creates a missing client or reuses an existing card without changing its contacts', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 0 });
    const findUniqueOrThrow = vi.fn().mockResolvedValue({ id: 'client-1' });
    const tx = { client: { createMany, findUniqueOrThrow } };
    const service = new ClientsService(testDb(), {} as never, {} as never);

    await expect(
      inTransaction(tx, () =>
        service.resolveForBooking(
          'brand-1',
          '+375291112233',
          'Анна',
          'Иванова',
          'anna@example.com',
        ),
      ),
    ).resolves.toEqual({ id: 'client-1' });
    expect(createMany).toHaveBeenCalledWith({
      data: [
        {
          brandId: 'brand-1',
          phone: '+375291112233',
          firstName: 'Анна',
          lastName: 'Иванова',
          email: 'anna@example.com',
          createdAt: expect.any(Date),
        },
      ],
      skipDuplicates: true,
    });
    expect(findUniqueOrThrow).toHaveBeenCalledWith({
      where: { brandId_phone: { brandId: 'brand-1', phone: '+375291112233' } },
    });
  });
});

describe('ClientsService.insertImported', () => {
  const createManyAndReturn = vi.fn();
  const publish = vi.fn();
  const tx = { client: { createManyAndReturn } };
  const service = new ClientsService(
    testDb({ $transaction: runIn(tx) }),
    { publish } as never,
    {} as never,
  );

  beforeEach(() => {
    createManyAndReturn.mockReset();
    publish.mockReset();
  });

  it('publishes a client.created event with a CLIENT_CREATED audit entry for each inserted client', async () => {
    createManyAndReturn.mockResolvedValue([
      {
        id: 'c1',
        firstName: 'Анна',
        lastName: 'Иванова',
        phone: '+375291112233',
      },
    ]);

    await expect(
      service.insertImported('business-1', [row], actor),
    ).resolves.toBe(1);

    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'client.created' }),
      expect.objectContaining({
        brandId: 'business-1',
        actor,
        data: { clientId: 'c1' },
        audit: expect.objectContaining({
          entityType: AuditEntity.CLIENT,
          entityId: 'c1',
          eventType: AuditEvent.CLIENT_CREATED,
          actionType: AuditActionType.CREATE,
          payload: { fullName: 'Анна Иванова', phone: '+375291112233' },
        }),
      }),
    );
  });

  it('does not write audit events for rows skipped as duplicates', async () => {
    createManyAndReturn.mockResolvedValue([]);

    await expect(
      service.insertImported('business-1', [row], actor),
    ).resolves.toBe(0);

    expect(publish).not.toHaveBeenCalled();
  });
});

function storedClient(overrides: Partial<Client> = {}): Client {
  return {
    id: 'c1',
    brandId: 'business-1',
    userId: null,
    firstName: 'Анна',
    lastName: 'Иванова',
    phone: '+375291112233',
    email: null,
    birthDate: null,
    birthMonthDay: null,
    gender: null,
    notes: null,
    servicesDiscountPercent: null,
    productsDiscountPercent: null,
    referredById: null,
    referredAt: null,
    referralRewardState: null,
    bannedAt: null,
    banReason: null,
    mailingsOptOutAt: null,
    acquisitionSource: null,
    acquisitionSourceDetail: null,
    acquisitionSourceFromBooking: false,
    acquisitionBookingId: null,
    acquiredAt: null,
    importedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('ClientsService.setBan', () => {
  const findFirst = vi.fn();
  const update = vi.fn();
  const publish = vi.fn();
  const tx = { client: { update } };
  const service = new ClientsService(
    testDb({ client: { findFirst }, $transaction: runIn(tx) }),
    { publish } as never,
    {} as never,
  );
  let current: Client;

  beforeEach(() => {
    findFirst.mockReset();
    update.mockReset();
    publish.mockReset();
    current = storedClient();
    findFirst.mockImplementation(async () => current);
    update.mockImplementation(async (args: { data: Partial<Client> }) => ({
      ...current,
      ...args.data,
    }));
  });

  it('bans a client and records the reason', async () => {
    await service.setBan(
      'business-1',
      'c1',
      { banned: true, reason: '  три неявки  ' },
      actor,
    );

    expect(update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { bannedAt: expect.any(Date), banReason: 'три неявки' },
    });
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'client.ban-changed' }),
      expect.objectContaining({
        actor,
        data: { clientId: 'c1', banned: true },
        audit: expect.objectContaining({
          entityType: AuditEntity.CLIENT,
          entityId: 'c1',
          eventType: AuditEvent.CLIENT_UPDATED,
          actionType: AuditActionType.MODIFY,
          payload: {
            changes: expect.arrayContaining([
              expect.objectContaining({ field: 'bannedAt', from: '—' }),
              expect.objectContaining({
                field: 'banReason',
                from: '—',
                to: 'три неявки',
              }),
            ]),
          },
        }),
      }),
    );
  });

  it('keeps the original ban time when only the reason changes', async () => {
    const bannedAt = new Date('2026-09-01T00:00:00.000Z');
    current = storedClient({ bannedAt, banReason: 'старая' });

    await service.setBan(
      'business-1',
      'c1',
      { banned: true, reason: 'новая' },
      actor,
    );

    expect(update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { bannedAt, banReason: 'новая' },
    });
  });

  it('clears the ban', async () => {
    current = storedClient({
      bannedAt: new Date('2026-09-01T00:00:00.000Z'),
      banReason: 'три неявки',
    });

    await service.setBan('business-1', 'c1', { banned: false }, actor);

    expect(update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { bannedAt: null, banReason: null },
    });
  });

  it('rejects a repeated ban with the same reason', async () => {
    current = storedClient({
      bannedAt: new Date('2026-09-01T00:00:00.000Z'),
      banReason: 'три неявки',
    });

    await expect(
      service.setBan(
        'business-1',
        'c1',
        { banned: true, reason: 'три неявки' },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'CLIENT_BAN_ALREADY_SET' });
    expect(update).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('rejects a ban without a reason', async () => {
    await expect(
      service.setBan(
        'business-1',
        'c1',
        { banned: true, reason: '   ' },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'BAD_REQUEST' });
    expect(update).not.toHaveBeenCalled();
  });
});

describe('ClientsService email filled while booking', () => {
  const stored = {
    id: 'c1',
    brandId: 'business-1',
    firstName: 'Анна',
    lastName: 'Иванова',
    phone: '+375291112233',
    email: null,
  } as Client;

  it('fills only an empty email inside the given transaction and returns what is stored', async () => {
    const tx = {
      client: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUniqueOrThrow: vi
          .fn()
          .mockResolvedValue({ email: 'other@example.test' }),
      },
    };
    const service = new ClientsService(
      testDb(),
      { publish: vi.fn() } as never,
      {} as never,
    );

    expect(
      await inTransaction(tx, () =>
        service.fillMissingEmail('c1', 'anna@example.test'),
      ),
    ).toBe('other@example.test');
    expect(tx.client.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', email: null },
      data: { email: 'anna@example.test' },
    });
  });

  it('audits only the email change', async () => {
    const publish = vi.fn();
    const tx = {};
    const service = new ClientsService(
      testDb(),
      { publish } as never,
      {} as never,
    );
    await inTransaction(tx, () =>
      service.publishEmailFilled(
        'business-1',
        stored,
        'anna@example.test',
        actor,
      ),
    );
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'client.email-filled' }),
      expect.objectContaining({
        brandId: 'business-1',
        actor,
        audit: expect.objectContaining({
          entityId: 'c1',
          eventType: AuditEvent.CLIENT_UPDATED,
          payload: {
            changes: [{ field: 'email', from: '—', to: 'anna@example.test' }],
          },
        }),
      }),
    );
  });
});
