import { Injectable } from '@nestjs/common';
import {
  PlatformBusinessStage,
  PlatformBusinessState,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LocationSetupFacade } from '../../location-setup/location-setup.facade.js';
import { SUMMARY_WINDOW_DAYS } from '../constants/platform-activity.constants.js';
import { ActivityDay } from '../interfaces/activity-day.interface.js';
import { ActivitySpan } from '../interfaces/activity-span.interface.js';
import { PlatformBrand } from '../interfaces/platform-brand.interface.js';
import { PlatformBrandsQuery } from '../queries/platform-brands.query.js';
import {
  everWorked,
  resolveBusinessStage,
  stageHistory,
} from '../rules/business-stage.rules.js';

/** Writes `PlatformBusinessState` from the activity days. */
@Injectable()
export class BusinessStatesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brands: PlatformBrandsQuery,
    private readonly setup: LocationSetupFacade,
  ) {}

  async exist(): Promise<boolean> {
    return (await this.db.platformBusinessState.findFirst()) !== null;
  }

  /**
   * `recompute` derives `everWorked` and `stageSince` from the whole history and forgets what was stored:
   * it follows a change of the thresholds. Without it a stage that changes starts now.
   */
  async refresh(
    now: Date,
    brandIds?: readonly string[],
    recompute = false,
  ): Promise<void> {
    const brands = await this.brands.list(brandIds);
    const ids = brands.map((brand) => brand.id);
    const since = TimeUtils.addDaysStr(
      TimeUtils.dateOnlyStr(now),
      1 - SUMMARY_WINDOW_DAYS,
    );
    const [spans, days, stored, launches] = await Promise.all([
      this.spans(ids),
      this.days(ids, recompute ? null : since),
      this.db.platformBusinessState.findMany({
        where: { brandId: { in: ids } },
      }),
      this.setup.launches(ids),
    ]);
    const storedByBrand = new Map(stored.map((row) => [row.brandId, row]));
    const launchByBrand = new Map<string, Date>();
    for (const { brandId, launchedAt } of launches) {
      const earliest = launchByBrand.get(brandId);
      if (!earliest || launchedAt < earliest)
        launchByBrand.set(brandId, launchedAt);
    }
    for (const brand of brands) {
      const state = this.stateOf(
        brand,
        spans.get(brand.id),
        days.get(brand.id) ?? [],
        launchByBrand.get(brand.id) ?? null,
        recompute ? undefined : storedByBrand.get(brand.id),
        since,
        now,
        recompute,
      );
      await this.db.platformBusinessState.upsert({
        where: { brandId: brand.id },
        create: { brandId: brand.id, ...state },
        update: state,
      });
    }
  }

  private stateOf(
    brand: PlatformBrand,
    span: ActivitySpan | undefined,
    days: readonly ActivityDay[],
    launch: Date | null,
    stored: PlatformBusinessState | undefined,
    since: string,
    now: Date,
    recompute: boolean,
  ) {
    const firstActivityAt = span ? noonOf(span.firstDay) : null;
    const launchedAt =
      [launch, firstActivityAt]
        .filter((date) => date !== null)
        .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    let stage: PlatformBusinessStage;
    let worked: boolean;
    let stageSince: Date;
    if (recompute) {
      const history = stageHistory(
        days,
        launch ? TimeUtils.dateOnlyStr(launch) : null,
        now,
      );
      ({ stage, everWorked: worked } = history);
      stageSince = history.sinceDay
        ? noonOf(history.sinceDay)
        : brand.createdAt;
    } else {
      worked = Boolean(stored?.everWorked) || everWorked(days);
      stage = resolveBusinessStage(
        {
          days,
          lastActivityDay: span?.lastDay ?? null,
          launched: launchedAt !== null,
          everWorked: worked,
        },
        now,
      );
      stageSince =
        stored?.stage === stage
          ? stored.stageSince
          : !stored && stage === PlatformBusinessStage.NOT_LAUNCHED
            ? brand.createdAt
            : now;
    }
    const recent = days.filter((day) => day.day >= since);
    return {
      stage,
      stageSince,
      launchedAt,
      firstActivityAt,
      lastActivityAt: span ? noonOf(span.lastDay) : null,
      everWorked: worked,
      bookings30: recent.reduce((sum, day) => sum + day.bookings, 0),
      sales30: recent.reduce((sum, day) => sum + day.sales, 0),
      computedAt: now,
    };
  }

  private async spans(
    brandIds: readonly string[],
  ): Promise<Map<string, ActivitySpan>> {
    const rows = await this.db.$queryRaw<ActivitySpan[]>(Prisma.sql`
      SELECT "brandId", to_char(min("day"), 'YYYY-MM-DD') AS "firstDay",
             to_char(max("day"), 'YYYY-MM-DD') AS "lastDay"
      FROM "PlatformActivityDaily"
      WHERE "brandId" = ANY(${[...brandIds]}::text[])
      GROUP BY 1`);
    return new Map(rows.map((row) => [row.brandId, row]));
  }

  private async days(
    brandIds: readonly string[],
    since: string | null,
  ): Promise<Map<string, ActivityDay[]>> {
    const rows = await this.db.platformActivityDaily.findMany({
      where: {
        brandId: { in: [...brandIds] },
        ...(since ? { day: { gte: TimeUtils.dateOnly(since) } } : {}),
      },
      orderBy: { day: 'asc' },
    });
    const byBrand = new Map<string, ActivityDay[]>();
    for (const { brandId, day, ...counts } of rows) {
      const days = byBrand.get(brandId) ?? [];
      days.push({ day: TimeUtils.dateOnlyStr(day), ...counts });
      byBrand.set(brandId, days);
    }
    return byBrand;
  }
}

/**
 * A day as an instant: noon UTC shows the same date in every zone the platform works in. It does not depend
 * on the time of the run, so a repeated run writes the same.
 */
const noonOf = (day: string) => new Date(`${day}T12:00:00Z`);
