import { Test } from '@nestjs/testing';
import { Prisma, StaffEarningSource, StaffEarningType } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { StaffCompensationService } from '../../compensation/services/staff-compensation.service.js';
import { EarningCalculator } from '../calculators/earning.calculator.js';
import { ProductSaleEarningReversalService } from './product-sale-earning-reversal.service.js';
import { StaffEarningWriterService } from './staff-earning-writer.service.js';
import { StaffEarningsService } from './staff-earnings.service.js';

const d = (value: string) => new Prisma.Decimal(value);
const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.STAFF } as never;

describe('StaffEarningsService - certificate and abonement sales', () => {
  const db = {
    staffEarning: {
      upsert: vi.fn((args: { create: Record<string, unknown> }) => ({
        id: 'new',
        ...args.create,
      })),
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    payrollPeriod: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  const compensation = { resolveForDate: vi.fn() };
  const location = {
    getLocale: vi
      .fn()
      .mockResolvedValue({ timezone: 'Europe/Minsk', currency: 'BYN' }),
  };
  let service: StaffEarningsService;

  const original = {
    id: 'e1',
    locationId: 'l1',
    staffId: 's1',
    orderId: 'o1',
    orderItemId: 'oi1',
    amount: d('15.00'),
    baseAmount: d('150.00'),
    ratePercent: d('10.00'),
    currency: 'BYN',
    description: 'Сертификат',
    compensationPlanId: 'p1',
    earnedOn: new Date('2026-12-01'),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    db.payrollPeriod.findFirst.mockResolvedValue(null);
    const module = await Test.createTestingModule({
      providers: [
        StaffEarningsService,
        EarningCalculator,
        StaffEarningWriterService,
        ProductSaleEarningReversalService,
        { provide: DatabaseService, useValue: db },
        { provide: StaffCompensationService, useValue: compensation },
        { provide: StaffService, useValue: {} },
        { provide: LocationService, useValue: location },
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
      ],
    }).compile();
    service = module.get(StaffEarningsService);
  });

  const line = {
    locationId: 'l1',
    orderId: 'o1',
    orderItemId: 'oi1',
    sellerStaffId: 's1',
    price: d('150.00'),
    currency: 'BYN',
    // 23:30 UTC on Dec 4 is Dec 5 in Minsk: the local sale day.
    occurredAt: new Date('2026-12-04T23:30:00Z'),
    description: 'Сертификат',
  };

  it('the seller earns the plan percent of the line price on the local sale day', async () => {
    compensation.resolveForDate.mockResolvedValue({
      id: 'p1',
      loyaltySaleCommissionPercent: d('10.00'),
    });
    const earning = (await service.recordForLoyaltySale(line, db as never))!;
    expect(compensation.resolveForDate.mock.calls[0][1]).toEqual(
      new Date('2026-12-05'),
    );
    expect(earning).toMatchObject({
      type: StaffEarningType.LOYALTY_SALE_COMMISSION,
      source: StaffEarningSource.LOYALTY_SALE,
      staffId: 's1',
      orderItemId: 'oi1',
      idempotencyKey: 'order-item:oi1:LOYALTY_SALE_COMMISSION',
    });
    expect((earning.amount as Prisma.Decimal).toFixed(2)).toBe('15.00');
  });

  it('no percent in the plan, no earning and no lock check', async () => {
    compensation.resolveForDate.mockResolvedValue({
      id: 'p1',
      loyaltySaleCommissionPercent: null,
    });
    await expect(
      service.recordForLoyaltySale(line, db as never),
    ).resolves.toBeNull();
    expect(db.payrollPeriod.findFirst).not.toHaveBeenCalled();
    expect(db.staffEarning.upsert).not.toHaveBeenCalled();
  });

  it('a refund takes back commission × refund / price on the refund day', async () => {
    db.staffEarning.findFirst.mockResolvedValue(original);
    db.staffEarning.findMany.mockResolvedValue([]);
    const earning = (await service.reverseForLoyaltyRefund(
      {
        orderItemId: 'oi1',
        refundAmount: d('50.00'),
        occurredAt: new Date('2026-12-04T10:00:00Z'),
        reason: 'Возврат',
        actor,
      },
      db as never,
    ))!;
    expect(earning).toMatchObject({
      type: StaffEarningType.CORRECTION,
      source: StaffEarningSource.LOYALTY_SALE,
      earnedOn: new Date('2026-12-04'),
      reversesEarningId: null,
      idempotencyKey: 'order-item:oi1:LOYALTY_SALE_COMMISSION:refund',
    });
    expect((earning.amount as Prisma.Decimal).toFixed(2)).toBe('-5.00');
  });

  it('a full refund reverses the whole earning and links it', async () => {
    db.staffEarning.findFirst.mockResolvedValue(original);
    db.staffEarning.findMany.mockResolvedValue([]);
    const earning = (await service.reverseForLoyaltyRefund(
      {
        orderItemId: 'oi1',
        refundAmount: d('150.00'),
        occurredAt: new Date('2026-12-04T10:00:00Z'),
        reason: 'Возврат',
        actor,
      },
      db as never,
    ))!;
    expect((earning.amount as Prisma.Decimal).toFixed(2)).toBe('-15.00');
    expect(earning.reversesEarningId).toBe('e1');
  });

  it('a sale without commission has nothing to take back', async () => {
    db.staffEarning.findFirst.mockResolvedValue(null);
    await expect(
      service.reverseForLoyaltyRefund(
        {
          orderItemId: 'oi1',
          refundAmount: d('50.00'),
          occurredAt: new Date(),
          reason: 'Возврат',
          actor,
        },
        db as never,
      ),
    ).resolves.toBeNull();
    expect(db.staffEarning.upsert).not.toHaveBeenCalled();
  });

  it('a voided sale takes back what is left on the original day', async () => {
    db.staffEarning.findMany
      .mockResolvedValueOnce([original])
      .mockResolvedValueOnce([{ amount: d('-5.00') }]);
    const [reversal] = await service.reverseForLoyaltyOrder(
      'l1',
      'o1',
      'Ошибка',
      actor,
      db as never,
    );
    expect((reversal.amount as Prisma.Decimal).toFixed(2)).toBe('-10.00');
    expect(reversal).toMatchObject({
      earnedOn: original.earnedOn,
      reversesEarningId: null,
      idempotencyKey: 'earning:e1:reversal',
    });
  });
});
