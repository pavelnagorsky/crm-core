import { DurationMode, Prisma, ServiceStatus, StaffKind } from '@prisma/client';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { CreateServiceDto } from '../dto/create-service.dto.js';
import { UpdateServiceDto } from '../dto/update-service.dto.js';
import { ServiceWriteService } from './service-write.service.js';

const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.OWNER };

const stored = (over: object = {}) => ({
  id: 's1',
  locationId: 'l1',
  performerKind: StaffKind.RESOURCE,
  durationMode: DurationMode.RANGE,
  categoryId: null,
  imageFileId: null,
  title: 'Пул',
  description: null,
  price: new Prisma.Decimal('25'),
  durationMinutes: 120,
  durationMinMinutes: 60,
  durationMaxMinutes: 240,
  durationStepMinutes: 30,
  bufferMinutes: 0,
  status: ServiceStatus.ACTIVE,
  sortOrder: 0,
  repeatIntervalDays: null,
  maxPartySize: null,
  category: null,
  imageFile: null,
  ...over,
});

function setup(old = stored()) {
  const db = {
    $transaction: vi.fn((run: (tx: unknown) => unknown) => run(db)),
    service: {
      findFirst: vi.fn().mockResolvedValue(old),
      create: vi.fn(({ data }: { data: object }) =>
        Promise.resolve(stored(data)),
      ),
      update: vi.fn(({ data }: { data: object }) =>
        Promise.resolve(
          stored(
            Object.fromEntries(
              Object.entries(data).filter(([, value]) => value !== undefined),
            ),
          ),
        ),
      ),
      createManyAndReturn: vi.fn(),
    },
  };
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ currency: 'BYN' }),
    getTerms: vi.fn().mockResolvedValue({ resource: { plural: 'столы' } }),
  };
  const publisher = { publish: vi.fn() };
  const staff = { assignAllResources: vi.fn() };
  const service = new ServiceWriteService(
    db as never,
    locations as never,
    { invalidate: vi.fn() } as never,
    publisher as never,
    staff as never,
  );
  return { db, publisher, service };
}

const create = (over: Partial<CreateServiceDto> = {}): CreateServiceDto => ({
  performerKind: StaffKind.RESOURCE,
  durationMode: DurationMode.RANGE,
  title: 'Пул',
  price: '25',
  durationMinutes: 120,
  durationMinMinutes: 60,
  durationMaxMinutes: 240,
  durationStepMinutes: 30,
  ...over,
});

const code = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: { errorCode: string }) => error.errorCode,
  );

describe('ServiceWriteService hourly price', () => {
  it('create: stores the grid of an hourly service', async () => {
    const { db, service } = setup();
    await service.create('l1', create(), actor);
    expect(db.service.create.mock.calls[0][0].data).toMatchObject({
      durationMode: DurationMode.RANGE,
      durationMinutes: 120,
      durationMinMinutes: 60,
      durationMaxMinutes: 240,
      durationStepMinutes: 30,
    });
  });

  it('create: a FIXED service has no grid', async () => {
    const { db, service } = setup();
    await service.create(
      'l1',
      create({
        durationMode: DurationMode.FIXED,
        durationMinMinutes: undefined,
        durationMaxMinutes: undefined,
        durationStepMinutes: undefined,
      }),
      actor,
    );
    expect(db.service.create.mock.calls[0][0].data).toMatchObject({
      durationMode: DurationMode.FIXED,
      durationMinMinutes: null,
      durationMaxMinutes: null,
      durationStepMinutes: null,
    });
  });

  it.each([
    ['FIXED with grid fields', { durationMode: DurationMode.FIXED }],
    ['RANGE without a grid', { durationMinMinutes: undefined }],
    ['a step of 45', { durationStepMinutes: 45 }],
    ['a default off the grid', { durationMinutes: 100 }],
    ['a max above 24 hours', { durationMaxMinutes: 1500 }],
  ])('create: 400 SERVICE_DURATION_RANGE_INVALID for %s', async (_, over) => {
    const { db, service } = setup();
    expect(await code(service.create('l1', create(over), actor))).toBe(
      ErrorCode.SERVICE_DURATION_RANGE_INVALID.code,
    );
    expect(db.service.create).not.toHaveBeenCalled();
  });

  it('update: 400 SERVICE_DURATION_MODE_LOCKED when the mode is sent', async () => {
    const { db, service } = setup();
    const dto = { durationMode: DurationMode.FIXED } as UpdateServiceDto;
    expect(await code(service.update('l1', 's1', dto, actor))).toBe(
      ErrorCode.SERVICE_DURATION_MODE_LOCKED.code,
    );
    expect(db.service.update).not.toHaveBeenCalled();
  });

  it('update: the grid is checked against the stored values', async () => {
    const { db, service } = setup();
    await service.update('l1', 's1', { durationMaxMinutes: 300 }, actor);
    expect(db.service.update.mock.calls[0][0].data).toMatchObject({
      durationMaxMinutes: 300,
    });
    await service.update('l1', 's1', { durationStepMinutes: 60 }, actor);
    expect(db.service.update).toHaveBeenCalledTimes(2);
    // A min of 100 puts the stored default 120 off the grid of step 30.
    expect(
      await code(service.update('l1', 's1', { durationMinMinutes: 100 }, actor)),
    ).toBe(ErrorCode.SERVICE_DURATION_RANGE_INVALID.code);
  });

  it('update: grid fields of a FIXED service are invalid', async () => {
    const { service } = setup(
      stored({
        durationMode: DurationMode.FIXED,
        durationMinMinutes: null,
        durationMaxMinutes: null,
        durationStepMinutes: null,
        durationMinutes: 45,
      }),
    );
    expect(
      await code(service.update('l1', 's1', { durationStepMinutes: 30 }, actor)),
    ).toBe(ErrorCode.SERVICE_DURATION_RANGE_INVALID.code);
    await expect(
      service.update('l1', 's1', { durationMinutes: 50 }, actor),
    ).resolves.toBeDefined();
  });

  it('starter services keep the mode and kind of their template', async () => {
    const { db, service } = setup();
    await service.createStarterServices(
      'l1',
      [
        {
          categoryId: 'c1',
          title: 'Пул',
          price: '25',
          sortOrder: 0,
          performerKind: StaffKind.RESOURCE,
          durationMode: DurationMode.RANGE,
          durationMinutes: 120,
          durationMinMinutes: 60,
          durationMaxMinutes: 240,
          durationStepMinutes: 30,
        },
      ],
      db as never,
    );
    expect(db.service.createManyAndReturn.mock.calls[0][0].data[0]).toMatchObject(
      {
        locationId: 'l1',
        status: ServiceStatus.INACTIVE,
        performerKind: StaffKind.RESOURCE,
        durationMode: DurationMode.RANGE,
      },
    );
  });
});
