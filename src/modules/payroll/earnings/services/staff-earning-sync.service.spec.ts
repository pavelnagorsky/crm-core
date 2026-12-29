import {
  CommissionBase,
  EarningChangeReason,
  Prisma,
  StaffEarning,
  StaffEarningSource,
  StaffEarningType,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { CompensationPlanWithRates } from '../../compensation/interfaces/compensation-plan-with-rates.interface.js';
import { CommissionTargetCalculator } from '../calculators/commission-target.calculator.js';
import { EarningCalculator } from '../calculators/earning.calculator.js';
import { CommissionSourceLine } from '../interfaces/commission-source-line.interface.js';
import { CommissionSyncSource } from '../interfaces/commission-sync-source.interface.js';
import { StaffEarningSyncService } from './staff-earning-sync.service.js';

const d = (value: string) => new Prisma.Decimal(value);
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

const PLAN = {
  id: 'plan-1',
  commissionBase: CommissionBase.CHARGED,
  serviceCommissionPercent: d('40'),
  productCommissionPercent: null,
  loyaltySaleCommissionPercent: null,
  serviceRates: [],
} as unknown as CompensationPlanWithRates;
const LATER_PLAN = {
  ...PLAN,
  id: 'plan-2',
  serviceCommissionPercent: d('50'),
} as CompensationPlanWithRates;

function visitLine(fields: Partial<CommissionSourceLine> = {}): CommissionSourceLine {
  return {
    lineKey: 'booking-item:item-1',
    type: StaffEarningType.SERVICE_COMMISSION,
    staffId: 'anna',
    active: true,
    originalOn: day('2026-11-28'),
    correctionReason: EarningChangeReason.VISIT_EDITED,
    description: 'Стрижка',
    refs: { bookingId: 'booking-1', bookingItemId: 'item-1' },
    serviceId: 'service-1',
    listPrice: d('100.00'),
    chargedPrice: d('100.00'),
    customPrice: null,
    ...fields,
  };
}

function row(fields: Partial<StaffEarning>): StaffEarning {
  return {
    id: 'earning-1',
    lineKey: 'booking-item:item-1',
    staffId: 'anna',
    type: StaffEarningType.SERVICE_COMMISSION,
    source: StaffEarningSource.BOOKING,
    earnedOn: day('2026-11-28'),
    correctsEarnedOn: null,
    amount: d('40.00'),
    baseAmount: d('100.00'),
    ratePercent: d('40'),
    compensationPlanId: 'plan-1',
    description: 'Стрижка',
    bookingId: 'booking-1',
    bookingItemId: 'item-1',
    orderId: null,
    orderItemId: null,
    ...fields,
  } as StaffEarning;
}

function source(lines: CommissionSourceLine[]): CommissionSyncSource {
  return {
    locationId: 'location-1',
    currency: 'BYN',
    timezone: 'Europe/Minsk',
    scope: { bookingId: 'booking-1' },
    lines,
  };
}

const trigger = {
  eventId: 'event-1',
  occurredAt: new Date('2026-12-03T09:00:00.000Z'),
  actor: { id: 'user-1', name: 'Ольга', role: AuditActorRole.OWNER },
  note: 'Ошибка администратора',
};

function setup(existing: StaffEarning[]) {
  const tx = { staffEarning: { findMany: vi.fn().mockResolvedValue(existing) } };
  const compensation = {
    findByIds: vi.fn(async (ids: string[]) =>
      new Map(
        [PLAN, LATER_PLAN]
          .filter((plan) => ids.includes(plan.id))
          .map((plan) => [plan.id, plan]),
      ),
    ),
    resolveForDate: vi.fn().mockResolvedValue(LATER_PLAN),
  };
  const placement = {
    place: vi.fn(
      async (
        _location: string,
        _tz: string,
        on: Date,
      ): Promise<{ earnedOn: Date; correctsEarnedOn: Date | null }> => ({
        earnedOn: on,
        correctsEarnedOn: null,
      }),
    ),
  };
  const writer = {
    insert: vi.fn(),
    idempotencyKey: vi.fn((input: Record<string, string>) =>
      Object.values(input).join(':'),
    ),
  };
  const service = new StaffEarningSyncService(
    compensation as never,
    new CommissionTargetCalculator(new EarningCalculator()),
    placement as never,
    writer as never,
    testDb(),
  );
  const written = () =>
    writer.insert.mock.calls.map(([data]) => ({
      staffId: data.staffId,
      amount: data.amount.toFixed(2),
      changeReason: data.changeReason,
    }));
  return { tx, service, compensation, placement, writer, written };
}

describe('StaffEarningSyncService', () => {
  it('writes the commission of a new line on its day, without a reason', async () => {
    const { tx, service, writer, written } = setup([]);

    await inTransaction(tx, () =>
      service.syncSource(source([visitLine()]), trigger),
    );

    // A master new on the line takes the plan of the line's day.
    expect(written()).toEqual([
      { staffId: 'anna', amount: '50.00', changeReason: null },
    ]);
    expect(writer.insert.mock.calls[0][0]).toMatchObject({
      lineKey: 'booking-item:item-1',
      earnedOn: day('2026-11-28'),
      sourceEventId: 'event-1',
      changeNote: null,
      idempotencyKey: 'sync:booking-item:item-1:anna:2026-11-28:event-1',
    });
  });

  it('writes nothing when the rows add up to the target: a repeated event changes nothing', async () => {
    const { tx, service, writer } = setup([row({})]);

    await expect(
      inTransaction(tx, () =>
        service.syncSource(source([visitLine()]), trigger),
      ),
    ).resolves.toEqual([]);
    expect(writer.insert).not.toHaveBeenCalled();
  });

  it('keeps the plan of the first row when the price changes', async () => {
    const { tx, service, written, writer } = setup([row({})]);

    await inTransaction(tx, () =>
      service.syncSource(
        source([visitLine({ chargedPrice: d('120.00') })]),
        trigger,
      ),
    );

    expect(written()).toEqual([
      {
        staffId: 'anna',
        amount: '8.00',
        changeReason: EarningChangeReason.VISIT_EDITED,
      },
    ]);
    expect(writer.insert.mock.calls[0][0]).toMatchObject({
      compensationPlanId: 'plan-1',
      changeNote: 'Ошибка администратора',
    });
  });

  it('moves the commission from the old master to the new one', async () => {
    const { tx, service, written } = setup([row({})]);

    await inTransaction(tx, () =>
      service.syncSource(source([visitLine({ staffId: 'olga' })]), trigger),
    );

    expect(written()).toEqual([
      {
        staffId: 'anna',
        amount: '-40.00',
        changeReason: EarningChangeReason.VISIT_EDITED,
      },
      {
        staffId: 'olga',
        amount: '50.00',
        changeReason: EarningChangeReason.VISIT_EDITED,
      },
    ]);
  });

  it('takes the commission back from a cancelled visit', async () => {
    const { tx, service, written } = setup([row({})]);

    await inTransaction(tx, () =>
      service.syncSource(
        source([
          visitLine({
            active: false,
            correctionReason: EarningChangeReason.VISIT_CANCELLED,
          }),
        ]),
        trigger,
      ),
    );

    expect(written()).toEqual([
      {
        staffId: 'anna',
        amount: '-40.00',
        changeReason: EarningChangeReason.VISIT_CANCELLED,
      },
    ]);
  });

  it('moves the commission with the visit day, the old day keeps nothing (B13)', async () => {
    const { tx, service, written, writer } = setup([row({})]);

    await inTransaction(tx, () =>
      service.syncSource(
        source([visitLine({ originalOn: day('2026-12-02') })]),
        trigger,
      ),
    );

    expect(written()).toEqual([
      {
        staffId: 'anna',
        amount: '-40.00',
        changeReason: EarningChangeReason.VISIT_EDITED,
      },
      {
        staffId: 'anna',
        amount: '40.00',
        changeReason: EarningChangeReason.VISIT_EDITED,
      },
    ]);
    expect(writer.insert.mock.calls.map(([data]) => data.earnedOn)).toEqual([
      day('2026-11-28'),
      day('2026-12-02'),
    ]);
  });

  it('counts a correction placed in an open period against the day it corrects', async () => {
    const { tx, service, writer } = setup([
      row({}),
      row({
        id: 'earning-2',
        earnedOn: day('2026-12-01'),
        correctsEarnedOn: day('2026-11-28'),
        amount: d('-40.00'),
      }),
    ]);

    await inTransaction(tx, () =>
      service.syncSource(source([visitLine({ active: false })]), trigger),
    );

    expect(writer.insert).not.toHaveBeenCalled();
  });

  it('places a correction of a closed day through the placement policy', async () => {
    const { tx, service, placement, writer } = setup([row({})]);
    placement.place.mockResolvedValue({
      earnedOn: day('2026-12-03'),
      correctsEarnedOn: day('2026-11-28'),
    });

    await inTransaction(tx, () =>
      service.syncSource(source([visitLine({ active: false })]), trigger),
    );

    expect(placement.place).toHaveBeenCalledWith(
      'location-1',
      'Europe/Minsk',
      day('2026-11-28'),
      trigger.occurredAt,
    );
    expect(writer.insert.mock.calls[0][0]).toMatchObject({
      earnedOn: day('2026-12-03'),
      correctsEarnedOn: day('2026-11-28'),
    });
  });

  it('takes a line the source no longer has to 0', async () => {
    const { tx, service, written } = setup([row({})]);

    await inTransaction(tx, () => service.syncSource(source([]), trigger));

    expect(written()).toEqual([
      {
        staffId: 'anna',
        amount: '-40.00',
        changeReason: EarningChangeReason.VISIT_EDITED,
      },
    ]);
  });

  it('reports the differences without writing on a dry run', async () => {
    const { tx, service, writer } = setup([row({})]);

    const differences = await inTransaction(tx, () =>
      service.differences(source([visitLine({ chargedPrice: d('120.00') })])),
    );

    expect(differences).toEqual([
      expect.objectContaining({
        lineKey: 'booking-item:item-1',
        staffId: 'anna',
        originalOn: '2026-11-28',
      }),
    ]);
    expect(differences[0].delta.toFixed(2)).toBe('8.00');
    expect(writer.insert).not.toHaveBeenCalled();
  });
});
