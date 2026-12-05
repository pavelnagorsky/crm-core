import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { PayrollFacade } from '../../payroll/payroll.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { PayrollCorrectionPreview } from '../interfaces/payroll-correction-preview.interface.js';
import { PayrollSourceSyncService } from './payroll-source-sync.service.js';

/**
 * What a change of a visit would do to closed payroll periods (docs/refactoring-plan.md, D3),
 * before it is saved: the visit as the change would leave it goes through the same line builder,
 * target calculator and placement as the payroll subscriber, nothing is written. Only corrections
 * of a closed (approved or paid) day count: changes inside open periods need no warning.
 */
@Injectable()
export class PayrollCorrectionPreviewService {
  constructor(
    private readonly db: DatabaseService,
    private readonly sources: PayrollSourceSyncService,
    private readonly payroll: PayrollFacade,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
  ) {}

  /** `old`: the visit now, for the names of masters the change takes off it. */
  async preview(
    old: BookingWithItems,
    draft: BookingWithItems,
  ): Promise<PayrollCorrectionPreview[]> {
    const corrections = await this.db.$transaction((tx) =>
      this.correctionsIn(tx, draft, new Date()),
    );
    if (corrections.length === 0) return [];
    const names = await this.staff.namesByIds([
      ...new Set(corrections.map((correction) => correction.staffId)),
    ]);
    const snapshots = new Map(
      [...old.items, ...draft.items].map((item) => [item.staffId, item.staffName]),
    );
    return corrections
      .map((correction) => ({
        ...correction,
        staffName:
          names.get(correction.staffId) ??
          snapshots.get(correction.staffId) ??
          '',
      }))
      .sort(
        (left, right) =>
          left.staffName.localeCompare(right.staffName, 'ru') ||
          left.correctsEarnedOn.localeCompare(right.correctsEarnedOn) ||
          left.placedOn.localeCompare(right.placedOn),
      );
  }

  /**
   * In the caller's transaction, staff names left empty: the differences the sync would write
   * for `draft` at `at`, placed, those of a closed day summed by master, placement and day.
   */
  async correctionsIn(
    tx: Prisma.TransactionClient,
    draft: BookingWithItems,
    at: Date,
  ): Promise<PayrollCorrectionPreview[]> {
    const differences = await this.sources.differencesOfDraft(tx, draft);
    if (differences.length === 0) return [];
    const locale = (
      await this.locations.getLocalesByIds([draft.locationId])
    ).get(draft.locationId);
    if (!locale) return [];
    const sums = new Map<string, PayrollCorrectionPreview>();
    for (const difference of differences) {
      const { earnedOn, correctsEarnedOn } = await this.payroll.place(
        tx,
        draft.locationId,
        locale.timezone,
        TimeUtils.dateOnly(difference.originalOn),
        at,
      );
      if (!correctsEarnedOn) continue;
      const placedOn = TimeUtils.dateOnlyStr(earnedOn);
      const corrects = TimeUtils.dateOnlyStr(correctsEarnedOn);
      const key = `${difference.staffId}|${placedOn}|${corrects}`;
      const sum = sums.get(key);
      if (sum) sum.amount = sum.amount.plus(difference.delta);
      else
        sums.set(key, {
          staffId: difference.staffId,
          staffName: '',
          amount: MoneyUtils.decimal(difference.delta),
          placedOn,
          correctsEarnedOn: corrects,
        });
    }
    return [...sums.values()].filter((sum) => !sum.amount.isZero());
  }
}
