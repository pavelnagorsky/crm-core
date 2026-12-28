import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingActivityService } from '../../bookings/aggregates/services/booking-activity.service.js';
import { OrderActivityService } from '../../orders/aggregates/services/order-activity.service.js';
import {
  HOURLY_DAYS,
  NIGHTLY_DAYS,
} from '../constants/platform-activity.constants.js';
import { PlatformBrandsQuery } from '../queries/platform-brands.query.js';
import { ActivityDaysService } from './activity-days.service.js';
import { BusinessStatesService } from './business-states.service.js';
import { FeatureDaysService } from './feature-days.service.js';

/**
 * Computes the platform tables again. Every run replaces what it covers, so it may be repeated.
 * Ranges end a day after the UTC today: zones east of UTC are already there.
 */
@Injectable()
export class PlatformActivityRefreshService {
  constructor(
    private readonly activity: ActivityDaysService,
    private readonly features: FeatureDaysService,
    private readonly states: BusinessStatesService,
    private readonly brands: PlatformBrandsQuery,
    private readonly bookings: BookingActivityService,
    private readonly orders: OrderActivityService,
  ) {}

  /** Today and yesterday of every zone, then the stages. The first run of all computes the whole history. */
  async hourly(now: Date, brandIds?: readonly string[]): Promise<void> {
    if (!(await this.states.exist())) return this.backfill(now, brandIds);
    const today = TimeUtils.dateOnlyStr(now);
    await this.activity.refresh(
      TimeUtils.addDaysStr(today, -HOURLY_DAYS),
      TimeUtils.addDaysStr(today, 1),
      brandIds,
    );
    await this.states.refresh(now, brandIds);
  }

  /** Two weeks of activity and features; the stages follow with the next hourly run. */
  async nightly(now: Date, brandIds?: readonly string[]): Promise<void> {
    const today = TimeUtils.dateOnlyStr(now);
    const from = TimeUtils.addDaysStr(today, -NIGHTLY_DAYS);
    const to = TimeUtils.addDaysStr(today, 1);
    await this.activity.refresh(from, to, brandIds);
    await this.features.refresh(from, to, now, brandIds);
  }

  /** The whole history, month by month; stored `everWorked` and `stageSince` are derived anew. */
  async backfill(
    now: Date,
    brandIds?: readonly string[],
    onMonth?: (month: string) => void,
  ): Promise<void> {
    const starts = [
      (await this.brands.list(brandIds))[0]?.createdAt,
      await this.bookings.firstCreatedAt(),
      await this.orders.firstCreatedAt(),
    ].filter((date) => date != null);
    const last = TimeUtils.addDaysStr(TimeUtils.dateOnlyStr(now), 1);
    // A day back: in a zone west of UTC the first record belongs to the day before.
    let from = starts.length
      ? TimeUtils.addDaysStr(
          TimeUtils.dateOnlyStr(
            new Date(Math.min(...starts.map((date) => date.getTime()))),
          ),
          -1,
        )
      : last;
    while (from <= last) {
      const next = TimeUtils.addDaysStr(from, 32).slice(0, 8) + '01';
      const to = [TimeUtils.addDaysStr(next, -1), last].sort()[0];
      await this.activity.refresh(from, to, brandIds);
      await this.features.refresh(from, to, now, brandIds);
      onMonth?.(from.slice(0, 7));
      from = next;
    }
    await this.states.refresh(now, brandIds, true);
  }
}
