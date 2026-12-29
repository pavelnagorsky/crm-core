import { Test } from '@nestjs/testing';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { EarningPlacementPolicy } from '../../periods/services/earning-placement.policy.js';
import { EarningCalculator } from '../calculators/earning.calculator.js';
import { PayrollPeriodEarningsRequestDto } from '../dto/payroll-period-earnings-request.dto.js';
import { StaffEarningWriterService } from './staff-earning-writer.service.js';
import { StaffEarningsService } from './staff-earnings.service.js';

describe('StaffEarningsService', () => {
  const db = {
    $transaction: vi.fn(
      (run: Promise<unknown>[] | ((tx: unknown) => unknown)) =>
        typeof run === 'function' ? run(db) : Promise.all(run),
    ),
    staffEarning: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    payrollPeriod: { findFirst: vi.fn() },
  };
  const location = {
    getLocale: vi.fn().mockResolvedValue({ timezone: 'UTC', currency: 'RUB' }),
  };

  let service: StaffEarningsService;

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        StaffEarningsService,
        EarningCalculator,
        StaffEarningWriterService,
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: EarningPlacementPolicy, useValue: {} },
        { provide: StaffService, useValue: {} },
        { provide: LocationService, useValue: location },
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
      ],
    }).compile();
    service = module.get(StaffEarningsService);
  });

  it('offsets the second earnings page by a full page and breaks date ties by id', async () => {
    db.staffEarning.findMany.mockResolvedValue([]);
    db.staffEarning.count.mockResolvedValue(40);

    await service.searchByPeriod('period-1', {
      page: 2,
      pageSize: 25,
    } as PayrollPeriodEarningsRequestDto);

    expect(db.staffEarning.findMany).toHaveBeenCalledWith({
      where: {
        location: { deletedAt: null, brand: { deletedAt: null } },
        payrollResult: { periodId: 'period-1' },
      },
      orderBy: [{ earnedOn: 'desc' }, { id: 'desc' }],
      skip: 25,
      take: 25,
    });
  });
});
