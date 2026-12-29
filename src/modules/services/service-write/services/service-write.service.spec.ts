import {
  DurationMode,
  Prisma,
  ServiceKind,
  ServiceStatus,
  StaffKind,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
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
  kind: ServiceKind.INDIVIDUAL,
  groupSeats: null,
  seatsPerBooking: null,
  peopleMax: null,
  peopleIncluded: null,
  extraPersonPrice: null,
  category: null,
  imageFile: null,
  ...over,
});

function setup(old = stored()) {
  const db = {
    $transaction: vi.fn((run: (tx: unknown) => unknown) => run(db)),
    serviceBundleItem: { count: vi.fn().mockResolvedValue(0) },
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
    assertFeature: vi.fn(),
  };
  const publisher = { publish: vi.fn() };
  const staff = { assignAllResources: vi.fn() };
  const service = new ServiceWriteService(
    testDb(db),
    locations as never,
    { invalidate: vi.fn() } as never,
    publisher as never,
    staff as never,
  );
  return { db, locations, publisher, service };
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
    await inTransaction(db, () =>
      service.createStarterServices('l1', [
        {
          categoryId: 'c1',
          title: 'Пул',
          price: '25',
          sortOrder: 0,
          performerKind: StaffKind.RESOURCE,
          peopleMax: 8,
          peopleIncluded: 4,
          extraPersonPrice: '5',
          durationMode: DurationMode.RANGE,
          durationMinutes: 120,
          durationMinMinutes: 60,
          durationMaxMinutes: 240,
          durationStepMinutes: 30,
        },
      ]),
    );
    expect(db.service.createManyAndReturn.mock.calls[0][0].data[0]).toMatchObject(
      {
        locationId: 'l1',
        status: ServiceStatus.INACTIVE,
        performerKind: StaffKind.RESOURCE,
        durationMode: DurationMode.RANGE,
        peopleMax: 8,
        peopleIncluded: 4,
        extraPersonPrice: '5',
      },
    );
  });
});

describe('ServiceWriteService guests', () => {
  it('create: stores the guests of a resource', async () => {
    const { db, service } = setup();
    await service.create(
      'l1',
      create({ peopleMax: 8, peopleIncluded: 4, extraPersonPrice: '5.00' }),
      actor,
    );
    expect(db.service.create.mock.calls[0][0].data).toMatchObject({
      peopleMax: 8,
      peopleIncluded: 4,
      extraPersonPrice: '5.00',
    });
  });

  it('create: no guests by default', async () => {
    const { db, service } = setup();
    await service.create('l1', create(), actor);
    expect(db.service.create.mock.calls[0][0].data).toMatchObject({
      peopleMax: null,
      peopleIncluded: null,
      extraPersonPrice: null,
    });
  });

  it('create: 400 SERVICE_PEOPLE_INVALID for guests on a service of people', async () => {
    const { service } = setup();
    expect(
      await code(
        service.create(
          'l1',
          create({
            performerKind: StaffKind.PERSON,
            durationMode: DurationMode.FIXED,
            durationMinMinutes: undefined,
            durationMaxMinutes: undefined,
            durationStepMinutes: undefined,
            peopleMax: 4,
          }),
          actor,
        ),
      ),
    ).toBe(ErrorCode.SERVICE_PEOPLE_INVALID.code);
  });

  it('create: 400 SERVICE_PARTY_MODE_CONFLICT with several tables and guests', async () => {
    const { service } = setup();
    expect(
      await code(service.create('l1', create({ peopleMax: 4, maxPartySize: 3 }), actor)),
    ).toBe(ErrorCode.SERVICE_PARTY_MODE_CONFLICT.code);
  });

  it('update: checks the merged result', async () => {
    const { service } = setup(
      stored({ peopleMax: 8, peopleIncluded: 4, extraPersonPrice: new Prisma.Decimal('5') }),
    );
    expect(await code(service.update('l1', 's1', { peopleMax: 3 }, actor))).toBe(
      ErrorCode.SERVICE_PEOPLE_INVALID.code,
    );
    expect(await code(service.update('l1', 's1', { maxPartySize: 4 }, actor))).toBe(
      ErrorCode.SERVICE_PARTY_MODE_CONFLICT.code,
    );
    expect(
      await code(service.update('l1', 's1', { extraPersonPrice: null }, actor)),
    ).toBe(ErrorCode.SERVICE_PEOPLE_INVALID.code);
    await expect(
      service.update('l1', 's1', { peopleMax: 6, peopleIncluded: 6, extraPersonPrice: null }, actor),
    ).resolves.toBeDefined();
  });

  it('update: 409 SERVICE_BUNDLE_GUESTS for guests on a service in a bundle', async () => {
    const { db, service } = setup();
    db.serviceBundleItem.count.mockResolvedValue(1);
    expect(await code(service.update('l1', 's1', { peopleMax: 4 }, actor))).toBe(
      ErrorCode.SERVICE_BUNDLE_GUESTS.code,
    );
    await expect(
      service.update('l1', 's1', { title: 'Новое' }, actor),
    ).resolves.toBeDefined();
  });

  it('update: clearing the guest price puts the currency into the journal line', async () => {
    const { publisher, service } = setup(
      stored({ peopleMax: 8, peopleIncluded: 4, extraPersonPrice: new Prisma.Decimal('5') }),
    );
    await service.update(
      'l1',
      's1',
      { peopleMax: null, peopleIncluded: null, extraPersonPrice: null },
      actor,
    );
    expect(publisher.publish.mock.calls[0][1].audit.payload.currency).toBe(
      'BYN',
    );
  });

  it('update: clearing the guests clears all three fields', async () => {
    const { db, service } = setup(
      stored({ peopleMax: 8, peopleIncluded: 4, extraPersonPrice: new Prisma.Decimal('5') }),
    );
    await service.update(
      'l1',
      's1',
      { peopleMax: null, peopleIncluded: null, extraPersonPrice: null },
      actor,
    );
    expect(db.service.update.mock.calls[0][0].data).toMatchObject({
      peopleMax: null,
      peopleIncluded: null,
      extraPersonPrice: null,
    });
  });
});

describe('ServiceWriteService group services', () => {
  const yoga = (over: Partial<CreateServiceDto> = {}) =>
    create({
      serviceKind: ServiceKind.GROUP,
      performerKind: StaffKind.PERSON,
      durationMode: DurationMode.FIXED,
      durationMinutes: 60,
      durationMinMinutes: undefined,
      durationMaxMinutes: undefined,
      durationStepMinutes: undefined,
      title: 'Йога',
      groupSeats: 12,
      ...over,
    });
  const storedYoga = () =>
    stored({
      kind: ServiceKind.GROUP,
      performerKind: StaffKind.PERSON,
      durationMode: DurationMode.FIXED,
      durationMinMinutes: null,
      durationMaxMinutes: null,
      durationStepMinutes: null,
      groupSeats: 12,
      seatsPerBooking: 2,
    });

  it('create: one seat in a booking by default, the seats go to the journal', async () => {
    const { db, publisher, service } = setup();
    await service.create('l1', yoga(), actor);
    expect(db.service.create.mock.calls[0][0].data).toMatchObject({
      kind: ServiceKind.GROUP,
      groupSeats: 12,
      seatsPerBooking: 1,
    });
    expect(publisher.publish.mock.calls[0][1].audit.payload).toMatchObject({
      groupSeats: 12,
    });
  });

  it('create: refused while group classes are off in the location', async () => {
    const { db, locations, service } = setup();
    locations.assertFeature.mockRejectedValue(new Error('off'));
    await expect(service.create('l1', yoga(), actor)).rejects.toThrow('off');
    expect(db.service.create).not.toHaveBeenCalled();
  });

  it('create: an individual service does not ask for the feature', async () => {
    const { locations, service } = setup();
    await service.create('l1', create(), actor);
    expect(locations.assertFeature).not.toHaveBeenCalled();
  });

  it('create: a group without seats is refused', async () => {
    const { service } = setup();
    expect(
      await code(service.create('l1', yoga({ groupSeats: undefined }), actor)),
    ).toBe(ErrorCode.SERVICE_GROUP_INVALID.code);
  });

  it('update: the kind never changes', async () => {
    const { service } = setup(storedYoga());
    expect(
      await code(
        service.update('l1', 's1', { serviceKind: ServiceKind.INDIVIDUAL }, actor),
      ),
    ).toBe(ErrorCode.SERVICE_KIND_LOCKED.code);
  });

  it('update: the class cannot get smaller than one booking takes', async () => {
    const { service } = setup(storedYoga());
    expect(
      await code(service.update('l1', 's1', { groupSeats: 1 }, actor)),
    ).toBe(ErrorCode.SERVICE_GROUP_INVALID.code);
  });
});
