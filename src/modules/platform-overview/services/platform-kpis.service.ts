import { Injectable } from '@nestjs/common';
import { PlatformBusinessStage } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BillingDirectoryService } from '../../billing/directory/services/billing-directory.service.js';
import { sumByCurrency } from '../../billing/rules/platform-money.rules.js';
import { DEFAULT_ADMIN_TIMEZONE } from '../../notifications/constants/email-admin.constants.js';
import { PlatformActivityFacade } from '../../platform-activity/platform-activity.facade.js';
import { PlatformBusinessRowsService } from '../../platform-businesses/services/platform-business-rows.service.js';
import { PlatformKpis } from '../interfaces/platform-kpis.interface.js';

const WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

/** Four numbers of «Обзор». Test businesses never count, a deleted one counts until the day it was deleted. */
@Injectable()
export class PlatformKpisService {
  constructor(
    private readonly businesses: PlatformBusinessRowsService,
    private readonly activity: PlatformActivityFacade,
    private readonly billing: BillingDirectoryService,
  ) {}

  async kpis(now = new Date()): Promise<PlatformKpis> {
    const before = new Date(now.getTime() - WINDOW_DAYS * DAY_MS);
    const earlier = new Date(now.getTime() - 2 * WINDOW_DAYS * DAY_MS);
    const { year, month } = TimeUtils.toZonedParts(now, DEFAULT_ADMIN_TIMEZONE);
    const monthStart = (shift: number) =>
      TimeUtils.zonedDayStart(year, month + shift, 1, DEFAULT_ADMIN_TIMEZONE);

    const rows = await this.businesses.load(undefined, now);
    const testIds = rows
      .filter((row) => row.profile?.isTest)
      .map((row) => row.id);
    const real = rows.filter((row) => !row.profile?.isTest);
    const living = real.filter((row) => !row.deletedAt);
    const livedThen = new Set(
      real
        .filter(
          (row) =>
            row.createdAt <= before &&
            (!row.deletedAt || row.deletedAt > before),
        )
        .map((row) => row.id),
    );
    const countThen = (ids: string[]) =>
      ids.filter((id) => livedThen.has(id)).length;

    const [workingThen, payingThen, thisMonth, lastMonth] = await Promise.all([
      this.activity.workingBrandIds(TimeUtils.dateOnlyStr(before)),
      this.billing.payingBrandIds(before),
      this.billing.money(monthStart(0), monthStart(1), testIds, now),
      this.billing.money(monthStart(-1), monthStart(0), testIds, now),
    ]);
    return {
      businesses: living.length,
      working: {
        current: living.filter(
          (row) => row.stage === PlatformBusinessStage.WORKING,
        ).length,
        previous: countThen(workingThen),
      },
      paying: {
        current: living.filter((row) => row.subscription?.isPaying).length,
        previous: countThen(payingThen),
      },
      newBusinesses: {
        current: living.filter((row) => row.createdAt > before).length,
        previous: real.filter(
          (row) => row.createdAt > earlier && row.createdAt <= before,
        ).length,
      },
      receivedThisMonth: thisMonth.received,
      receivedLastMonth: lastMonth.received,
      monthlyIncome: sumByCurrency([
        ...thisMonth.planIncome,
        ...thisMonth.aiIncome,
      ]),
    };
  }
}
