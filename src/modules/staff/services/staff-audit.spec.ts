import { StaffKind } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { StaffService } from './staff.service.js';
import { createBillingFacadeStub } from '../../billing/testing/billing-facade.stub.js';
import { StaffCreationService } from './staff-creation.service.js';
import { StaffSeatsService } from './staff-seats.service.js';

describe('Staff assignments and shifts audit', () => {
  const actor = { id: 'owner', name: 'Owner', role: AuditActorRole.OWNER };
  const row = {
    id: 'staff',
    locationId: 'location',
    name: 'Anna',
    avatarFileId: null,
    staffServices: [{ serviceId: 'cut' }],
  };
  const events = { publish: vi.fn() };
  const staff = { findFirst: vi.fn(), update: vi.fn() };
  const tx = {
    staff,
    staffService: {
      count: vi.fn().mockResolvedValue(1),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    staffShift: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  };
  const db = {
    staff,
    $transaction: vi.fn(),
  };
  const service = new StaffService(
    testDb(db),
    events as never,
    {} as never,
    {} as never,
    {} as never,
    { invalidate: vi.fn() } as never,
    new StaffSeatsService(testDb(), createBillingFacadeStub()),
  );
  beforeEach(() => {
    vi.resetAllMocks();
    db.staff.findFirst.mockResolvedValue(row);
    db.staff.update.mockResolvedValue(row);
    db.$transaction.mockImplementation((operation) => operation(tx));
  });

  it('records assignment removal even when no staff profile fields change', async () => {
    await service.update('location', 'staff', { serviceIds: [] }, actor);
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'staff.updated' }),
      expect.objectContaining({
        actor,
        audit: expect.objectContaining({
          eventType: 'STAFF_UPDATED',
          payload: {
            changes: [{ field: 'services', from: '["cut"]', to: '[]' }],
          },
        }),
      }),
    );
  });

  it('does not report a reordered service list as a change', async () => {
    db.staff.findFirst.mockResolvedValue({
      ...row,
      staffServices: [{ serviceId: 'wash' }, { serviceId: 'cut' }],
    });
    await service.update(
      'location',
      'staff',
      { serviceIds: ['cut', 'wash'] },
      actor,
    );
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('records an avatar replacement', async () => {
    db.staff.update.mockResolvedValue({ ...row, avatarFileId: 'avatar' });
    await service.update(
      'location',
      'staff',
      { avatarFileId: 'avatar' },
      actor,
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'staff.updated' }),
      expect.objectContaining({
        audit: expect.objectContaining({
          payload: {
            changes: [
              expect.objectContaining({ field: 'avatarFileId', to: 'avatar' }),
            ],
          },
        }),
      }),
    );
  });

  it('retains deleted shift times when the selected range is cleared', async () => {
    tx.staffShift.findMany.mockResolvedValue([
      {
        date: new Date('2026-11-04'),
        startMinute: 540,
        endMinute: 1080,
      },
    ]);
    const result = await service.replaceShifts(
      'location',
      'staff',
      { from: '2026-11-04', to: '2026-11-04', shifts: [] },
      actor,
    );
    expect(result).toEqual([]);
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'staff.shifts-updated' }),
      expect.objectContaining({
        audit: expect.objectContaining({
          eventType: 'STAFF_SHIFTS_UPDATED',
          payload: {
            startDate: '2026-11-04',
            endDate: '2026-11-04',
            before: [
              { date: '2026-11-04', startTime: '09:00', endTime: '18:00' },
            ],
            after: [],
          },
        }),
      }),
    );
  });

  it('does not record shifts if replacing them fails', async () => {
    tx.staffShift.findMany.mockResolvedValue([]);
    tx.staffShift.createMany.mockRejectedValue(new Error('Insert failed'));
    await expect(
      service.replaceShifts(
        'location',
        'staff',
        {
          from: '2026-11-04',
          to: '2026-11-04',
          shifts: [
            { date: '2026-11-04', startTime: '09:00', endTime: '18:00' },
          ],
        },
        actor,
      ),
    ).rejects.toThrow('Insert failed');
    expect(events.publish).not.toHaveBeenCalled();
  });
});

describe('Staff creation audit', () => {
  const actor = { id: 'owner', name: 'Owner', role: AuditActorRole.OWNER };
  const events = { publish: vi.fn() };
  const staff = { create: vi.fn(), findMany: vi.fn() };
  const tx = { staff };
  const db = { staff, $transaction: vi.fn() };
  const locations = {
    findById: vi.fn(),
    getTerms: vi.fn(),
  };
  const service = new StaffCreationService(
    testDb(db),
    events as never,
    locations as never,
    { invalidate: vi.fn() } as never,
    {} as never,
    new StaffSeatsService(testDb(), createBillingFacadeStub()),
  );
  const created = (kind: StaffKind, name: string) => ({
    id: 'staff-1',
    locationId: 'location',
    name,
    kind,
    roleTitle: null,
    priceLevelId: null,
  });
  const payload = () => events.publish.mock.calls[0][1].audit.payload;

  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((operation) => operation(tx));
    locations.findById.mockResolvedValue({ brandId: 'brand' });
    locations.getTerms.mockResolvedValue({ resource: { nom: 'стол' } });
    staff.findMany.mockResolvedValue([]);
  });

  it('keeps the word of the location for a created resource', async () => {
    staff.create.mockResolvedValue(created(StaffKind.RESOURCE, 'Пул'));
    await service.create(
      'location',
      { kind: StaffKind.RESOURCE, name: 'Пул', serviceIds: [] } as never,
      actor,
    );
    expect(payload()).toEqual({
      name: 'Пул',
      roleTitle: null,
      kind: StaffKind.RESOURCE,
      resourceTerm: 'стол',
    });
  });

  it('adds no word for a person', async () => {
    staff.create.mockResolvedValue(created(StaffKind.PERSON, 'Анна'));
    await service.create(
      'location',
      { kind: StaffKind.PERSON, name: 'Анна', serviceIds: [] } as never,
      actor,
    );
    expect(payload()).not.toHaveProperty('resourceTerm');
    expect(locations.getTerms).not.toHaveBeenCalled();
  });
});
