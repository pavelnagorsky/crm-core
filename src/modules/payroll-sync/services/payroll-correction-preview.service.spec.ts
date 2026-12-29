import { Prisma, StaffEarningType } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { booking } from '../../bookings/testing/factories/booking.factory.js';
import { CommissionSyncDifference } from '../../payroll/earnings/interfaces/commission-sync-difference.interface.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { PayrollCorrectionPreviewService } from './payroll-correction-preview.service.js';

const CLOSED_UNTIL = '2026-11-30';
const TODAY = '2026-12-05';

function difference(
  staffId: string,
  originalOn: string,
  delta: string,
  lineKey = `booking-item:${staffId}`,
): CommissionSyncDifference {
  return {
    lineKey,
    staffId,
    type: StaffEarningType.SERVICE_COMMISSION,
    originalOn,
    target: new Prisma.Decimal(0),
    current: new Prisma.Decimal(0),
    delta: new Prisma.Decimal(delta),
  };
}

function setup(differences: CommissionSyncDifference[]) {
  const tx = {};
  const db = { $transaction: vi.fn((run: (client: unknown) => unknown) => run(tx)) };
  const sources = { differencesOfDraft: vi.fn().mockResolvedValue(differences) };
  // November is approved: its corrections land on the day of the change.
  const payroll = {
    place: vi.fn((_location, _zone, originalOn: Date) =>
      Promise.resolve(
        TimeUtils.dateOnlyStr(originalOn) <= CLOSED_UNTIL
          ? {
              earnedOn: TimeUtils.dateOnly(TODAY),
              correctsEarnedOn: originalOn,
            }
          : { earnedOn: originalOn, correctsEarnedOn: null },
      ),
    ),
  };
  const locations = {
    getLocalesByIds: vi
      .fn()
      .mockResolvedValue(
        new Map([['biz', { timezone: 'Europe/Minsk', currency: 'BYN' }]]),
      ),
  };
  const staff = {
    namesByIds: vi.fn().mockResolvedValue(new Map([['anna', 'Анна']])),
  };
  const service = new PayrollCorrectionPreviewService(
    testDb(db),
    sources as never,
    payroll as never,
    locations as never,
    staff as never,
  );
  return { service, sources, payroll, staff, tx };
}

describe('PayrollCorrectionPreviewService', () => {
  const old = booking({ item: { staffId: 'olga', staffName: 'Ольга' } });
  const draft = booking({ item: { staffId: 'anna', staffName: 'Anna' } });

  it('lists the corrections of closed days by master, placement and corrected day', async () => {
    const { service, sources, payroll } = setup([
      difference('anna', '2026-11-28', '-10.00', 'booking-item:1'),
      difference('anna', '2026-11-28', '-5.00', 'booking-item:2'),
      difference('olga', '2026-11-28', '5.00'),
      // An open day: no warning.
      difference('anna', '2026-12-02', '15.00', 'booking-item:3'),
    ]);

    const corrections = await service.preview(old, draft);

    expect(sources.differencesOfDraft).toHaveBeenCalledWith(draft);
    expect(payroll.place).toHaveBeenCalledTimes(4);
    expect(
      corrections.map((row) => ({ ...row, amount: row.amount.toFixed(2) })),
    ).toEqual([
      {
        staffId: 'anna',
        staffName: 'Анна',
        amount: '-15.00',
        placedOn: TODAY,
        correctsEarnedOn: '2026-11-28',
      },
      {
        staffId: 'olga',
        staffName: 'Ольга',
        amount: '5.00',
        placedOn: TODAY,
        correctsEarnedOn: '2026-11-28',
      },
    ]);
  });

  it('drops sums that cancel out and returns nothing for open periods', async () => {
    const { service, staff } = setup([
      difference('anna', '2026-11-28', '-5.00', 'booking-item:1'),
      difference('anna', '2026-11-28', '5.00', 'booking-item:2'),
      difference('olga', '2026-12-03', '-20.00'),
    ]);

    await expect(service.preview(old, draft)).resolves.toEqual([]);
    expect(staff.namesByIds).not.toHaveBeenCalled();
  });

  it('keeps corrections of different closed days apart', async () => {
    const { service } = setup([
      difference('anna', '2026-11-28', '-15.00'),
      difference('anna', '2026-10-30', '15.00', 'booking-item:2'),
    ]);

    const corrections = await service.preview(old, draft);

    expect(
      corrections.map((row) => [row.correctsEarnedOn, row.amount.toFixed(2)]),
    ).toEqual([
      ['2026-10-30', '15.00'],
      ['2026-11-28', '-15.00'],
    ]);
  });
});
