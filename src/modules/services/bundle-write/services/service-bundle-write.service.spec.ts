import { DurationMode, ServiceKind } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { CreateServiceBundleDto } from '../dto/create-service-bundle.dto.js';
import { ServiceBundleWriteService } from './service-bundle-write.service.js';

const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.OWNER };

const dto = (): CreateServiceBundleDto =>
  ({
    title: 'Комплекс',
    items: [{ serviceId: 's1' }, { serviceId: 's2' }],
  }) as CreateServiceBundleDto;

function setup(
  modes: DurationMode[],
  peopleMax: number | null = null,
  kind: ServiceKind = ServiceKind.INDIVIDUAL,
) {
  const db = { $transaction: vi.fn() };
  const catalog = {
    resolveServicesForBooking: vi
      .fn()
      .mockResolvedValue(
        modes.map((durationMode) => ({ durationMode, peopleMax, kind })),
      ),
  };
  const service = new ServiceBundleWriteService(
    testDb(db),
    {} as never,
    catalog as never,
    {} as never,
    {} as never,
  );
  return { db, service };
}

const code = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: { errorCode: string }) => error.errorCode,
  );

describe('ServiceBundleWriteService guests', () => {
  it('409 SERVICE_BUNDLE_GUESTS when a service with guests is in the bundle', async () => {
    const { db, service } = setup([DurationMode.FIXED, DurationMode.FIXED], 4);
    expect(await code(service.create('l1', dto(), actor))).toBe(
      ErrorCode.SERVICE_BUNDLE_GUESTS.code,
    );
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('ServiceBundleWriteService group services', () => {
  it('409 SERVICE_BUNDLE_GROUP_SERVICE when a group service is in the bundle', async () => {
    const { db, service } = setup(
      [DurationMode.FIXED, DurationMode.FIXED],
      null,
      ServiceKind.GROUP,
    );
    expect(await code(service.create('l1', dto(), actor))).toBe(
      ErrorCode.SERVICE_BUNDLE_GROUP_SERVICE.code,
    );
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('ServiceBundleWriteService hourly services', () => {
  it('409 SERVICE_BUNDLE_HOURLY when an hourly service is in the bundle', async () => {
    const { db, service } = setup([DurationMode.FIXED, DurationMode.RANGE]);
    expect(await code(service.create('l1', dto(), actor))).toBe(
      ErrorCode.SERVICE_BUNDLE_HOURLY.code,
    );
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
