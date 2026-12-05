import { Test } from '@nestjs/testing';
import { StaffEarningType } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { StaffCompensationService } from '../../compensation/services/staff-compensation.service.js';
import { EarningCalculator } from '../calculators/earning.calculator.js';
import { ProductSaleEarningReversalService } from './product-sale-earning-reversal.service.js';
import { StaffEarningWriterService } from './staff-earning-writer.service.js';
import { StaffEarningsService } from './staff-earnings.service.js';

describe('StaffEarningsService.createManual', () => {
  const tx = {
    payrollPeriod: { findFirst: vi.fn() },
    staffEarning: { upsert: vi.fn() },
  };
  const db = {
    $transaction: vi.fn((run: (client: unknown) => unknown) => run(tx)),
    payrollPeriod: { findFirst: vi.fn() },
    staffEarning: { upsert: vi.fn() },
  };
  const publisher = { publish: vi.fn() };
  const actor = { id: 'user-1', name: 'Admin', role: AuditActorRole.OWNER };
  const dto = {
    type: StaffEarningType.BONUS,
    amount: '10.00',
    reason: 'Bonus',
    earnedOn: '2026-09-15',
  };

  let service: StaffEarningsService;

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        StaffEarningsService,
        EarningCalculator,
        StaffEarningWriterService,
        ProductSaleEarningReversalService,
        { provide: DatabaseService, useValue: db },
        { provide: StaffCompensationService, useValue: {} },
        {
          provide: StaffService,
          useValue: {
            findById: vi.fn().mockResolvedValue({ locationId: 'loc-1' }),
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

  it('checks the closed period inside the transaction, before the insert', async () => {
    tx.payrollPeriod.findFirst.mockResolvedValue(null);
    tx.staffEarning.upsert.mockImplementation(
      ({ create }: { create: object }) =>
        Promise.resolve({ id: 'earn-1', ...create }),
    );

    await service.createManual('loc-1', 'staff-1', dto as never, actor);

    expect(db.payrollPeriod.findFirst).not.toHaveBeenCalled();
    expect(tx.payrollPeriod.findFirst).toHaveBeenCalledTimes(1);
    expect(tx.payrollPeriod.findFirst.mock.invocationCallOrder[0]).toBeLessThan(
      tx.staffEarning.upsert.mock.invocationCallOrder[0],
    );
  });

  it('refuses a closed period without inserting', async () => {
    tx.payrollPeriod.findFirst.mockResolvedValue({ id: 'period-1' });

    await expect(
      service.createManual('loc-1', 'staff-1', dto as never, actor),
    ).rejects.toBeInstanceOf(AppException);
    expect(tx.staffEarning.upsert).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });
});
