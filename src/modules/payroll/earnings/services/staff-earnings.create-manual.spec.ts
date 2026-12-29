import { Test } from '@nestjs/testing';
import { PayrollPeriodStatus, StaffEarningType, StaffKind } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { EarningPlacementPolicy } from '../../periods/services/earning-placement.policy.js';
import { EarningCalculator } from '../calculators/earning.calculator.js';
import {
  manualEarningRequestHash,
  periodCorrectionRequestHash,
} from '../rules/earning-request-hash.rules.js';
import { StaffEarningWriterService } from './staff-earning-writer.service.js';
import { StaffEarningsService } from './staff-earnings.service.js';

const KEY = '7b0c3b52-3f0e-4d55-9a57-3f5d3c1f6a10';

describe('StaffEarningsService keyed writes', () => {
  const tx = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    staffEarning: { upsert: vi.fn(), findUnique: vi.fn() },
  };
  const db = {
    $transaction: vi.fn((run: (client: unknown) => unknown) => run(tx)),
  };
  const publisher = { publish: vi.fn() };
  const placement = { place: vi.fn() };
  const actor = { id: 'user-1', name: 'Admin', role: AuditActorRole.OWNER };
  const dto = {
    type: StaffEarningType.BONUS,
    amount: '10.00',
    reason: 'Bonus',
    earnedOn: '2026-09-15',
    idempotencyKey: KEY,
  };
  const hash = manualEarningRequestHash({
    staffId: 'staff-1',
    type: dto.type,
    amount: MoneyUtils.decimal('10.00'),
    reason: 'Bonus',
    earnedOn: '2026-09-15',
  });

  let service: StaffEarningsService;
  const findStaff = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    findStaff.mockResolvedValue({ locationId: 'loc-1', kind: StaffKind.PERSON });
    tx.staffEarning.findUnique.mockResolvedValue(null);
    tx.$queryRaw.mockResolvedValue([]);
    tx.staffEarning.upsert.mockImplementation(
      ({ create }: { create: object }) =>
        Promise.resolve({ id: 'earn-1', ...create }),
    );
    const module = await Test.createTestingModule({
      providers: [
        StaffEarningsService,
        EarningCalculator,
        StaffEarningWriterService,
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: EarningPlacementPolicy, useValue: placement },
        {
          provide: StaffService,
          useValue: {
            findById: findStaff,
          },
        },
        {
          provide: LocationService,
          useValue: {
            getLocale: vi
              .fn()
              .mockResolvedValue({ timezone: 'UTC', currency: 'RUB' }),
          },
        },
        { provide: DomainEventPublisher, useValue: publisher },
      ],
    }).compile();
    service = module.get(StaffEarningsService);
  });

  it('answers 409 for a resource and writes nothing', async () => {
    findStaff.mockResolvedValue({ locationId: 'loc-1', kind: StaffKind.RESOURCE });
    await expect(
      service.createManual('loc-1', 'staff-1', dto as never, actor),
    ).rejects.toMatchObject({ status: 409 });
    expect(tx.staffEarning.upsert).not.toHaveBeenCalled();
  });

  it('checks the closed period inside the transaction, FOR SHARE, before the insert', async () => {
    const earning = await service.createManual(
      'loc-1',
      'staff-1',
      dto as never,
      actor,
    );

    expect(earning).toMatchObject({
      idempotencyKey: `manual:${KEY}`,
      requestHash: hash,
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [sql] = tx.$queryRaw.mock.calls[0] as [string[]];
    expect(sql.join('?')).toContain('FOR SHARE');
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.staffEarning.upsert.mock.invocationCallOrder[0],
    );
    expect(publisher.publish).toHaveBeenCalledTimes(1);
  });

  it('refuses a closed period without inserting', async () => {
    tx.$queryRaw.mockResolvedValue([
      { status: PayrollPeriodStatus.APPROVED, endDate: new Date() },
    ]);

    await expect(
      service.createManual('loc-1', 'staff-1', dto as never, actor),
    ).rejects.toBeInstanceOf(AppException);
    expect(tx.staffEarning.upsert).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('a retry with the same key and request returns the first earning and writes nothing', async () => {
    const first = { id: 'earn-0', requestHash: hash };
    tx.staffEarning.findUnique.mockResolvedValue(first);

    await expect(
      service.createManual('loc-1', 'staff-1', dto as never, actor),
    ).resolves.toBe(first);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.staffEarning.upsert).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('the key with another request is 409 STAFF_EARNING_IDEMPOTENCY_CONFLICT', async () => {
    tx.staffEarning.findUnique.mockResolvedValue({
      id: 'earn-0',
      requestHash: hash,
    });

    await expect(
      service.createManual(
        'loc-1',
        'staff-1',
        { ...dto, amount: '20.00' } as never,
        actor,
      ),
    ).rejects.toMatchObject({
      errorCode: 'STAFF_EARNING_IDEMPOTENCY_CONFLICT',
    });
    expect(tx.staffEarning.upsert).not.toHaveBeenCalled();
  });

  it('a period correction is keyed by its result and placed in an open day', async () => {
    const placed = new Date('2026-12-07T00:00:00Z');
    placement.place.mockResolvedValue({
      earnedOn: placed,
      correctsEarnedOn: null,
    });
    const params = {
      locationId: 'loc-1',
      staffId: 'staff-1',
      resultId: 'result-1',
      amount: MoneyUtils.decimal('-5.00'),
      currency: 'RUB',
      timezone: 'UTC',
      earnedOn: new Date('2026-12-01T00:00:00Z'),
      reason: 'Ошибка в расчёте',
      key: KEY,
      actor,
    };

    const earning = await service.createPeriodCorrection(params);

    expect(earning).toMatchObject({
      earnedOn: placed,
      idempotencyKey: `correction:result-1:${KEY}`,
      requestHash: periodCorrectionRequestHash({
        resultId: 'result-1',
        amount: params.amount,
        reason: params.reason,
      }),
    });

    tx.staffEarning.findUnique.mockResolvedValue(earning);
    await expect(service.createPeriodCorrection(params)).resolves.toBe(
      earning,
    );
    await expect(
      service.createPeriodCorrection({ ...params, reason: 'Другое' }),
    ).rejects.toMatchObject({
      errorCode: 'STAFF_EARNING_IDEMPOTENCY_CONFLICT',
    });
  });
});
