import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { DEFAULT_ADMIN_TIMEZONE as ZONE } from '../../notifications/constants/email-admin.constants.js';
import { PlatformActivityFacade } from '../../platform-activity/platform-activity.facade.js';
import { PlatformRegistrationsService } from '../../platform-users/services/platform-registrations.service.js';
import { WORKING_WEEKS } from '../constants/analytics.constants.js';
import { AnalyticsLoss } from '../enums/analytics-loss.enum.js';
import { AnalyticsMetric as Metric } from '../enums/analytics-metric.enum.js';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsTab } from '../enums/analytics-tab.enum.js';
import { AnalyticsLists } from '../interfaces/analytics-lists.type.js';
import { AnalyticsScope } from '../interfaces/analytics-scope.interface.js';
import { GrowthSnapshot } from '../interfaces/growth-snapshot.interface.js';
import {
  byActivity,
  idsOf,
  isWorking,
  listKey,
  livedAt,
} from '../rules/business-lists.js';
import { lostBusinesses } from '../rules/lost-businesses.js';
import { newcomerJourney, onTheWaySince } from '../rules/newcomer-journey.js';
import {
  invitedOf,
  registrationFilter,
  withoutBusinessFilter,
} from '../rules/registration-filter.js';
import { slices } from '../rules/slices.js';
import { weekStarts, workingWeeks } from '../rules/working-weeks.js';
import { AnalyticsScopeService } from './analytics-scope.service.js';
import { AnalyticsSnapshotsService } from './analytics-snapshots.service.js';

/** «Рост»: are there more of them. */
@Injectable()
export class AnalyticsGrowthService {
  constructor(
    private readonly snapshots: AnalyticsSnapshotsService,
    private readonly scope: AnalyticsScopeService,
    private readonly registrations: PlatformRegistrationsService,
    private readonly activity: PlatformActivityFacade,
  ) {}

  snapshot(period: AnalyticsPeriod, now = new Date()): Promise<GrowthSnapshot> {
    return this.snapshots.get(AnalyticsTab.GROWTH, [period], now, async () =>
      this.count(await this.scope.load(period, now)),
    );
  }

  private async count(scope: AnalyticsScope): Promise<GrowthSnapshot> {
    const { now, range, businesses, living, testBrandIds } = scope;
    const [people, work] = await Promise.all([
      this.people(scope),
      this.work(scope),
    ]);
    const { journey } = people;
    const created = living
      .filter(({ createdAt }) => createdAt >= range.from)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const notRenewed = lostBusinesses(businesses, range, now)
      .filter(({ loss }) => loss === AnalyticsLoss.NOT_RENEWED)
      .map(({ brandId }) => brandId);
    const { previous } = range;
    return {
      computedAt: now,
      range,
      lists: {
        ...work.lists,
        [listKey(Metric.NEW_BUSINESSES)]: idsOf(created),
        [listKey(Metric.NOT_RENEWED)]: notRenewed,
        [listKey(Metric.JOURNEY_NOT_SET_UP)]: journey.notSetUp,
        [listKey(Metric.JOURNEY_NOT_WORKING)]: journey.notWorked,
        [listKey(Metric.JOURNEY_NOT_PAID)]: journey.notPaid,
      },
      people: { testBrandIds, ownerIds: people.ownerIds },
      registrations: people.registrations,
      invited: people.invited,
      newBusinesses: {
        current: created.length,
        previous:
          previous &&
          businesses.filter(
            (row) =>
              row.createdAt >= previous.from &&
              row.createdAt < previous.to &&
              livedAt(previous.to)(row),
          ).length,
      },
      working: work.working,
      businesses: living.length,
      notRenewed: notRenewed.length,
      journey: {
        reached: journey.reached,
        onTheWay: journey.onTheWay,
        withoutBusiness: journey.withoutBusiness,
        notPaidOnTrial: journey.notPaidOnTrial,
      },
      weeks: work.weeks,
      sources: people.sources,
      methods: people.methods,
    };
  }

  private async people({
    now,
    range,
    businesses,
    testBrandIds,
  }: AnalyticsScope) {
    const everyone = registrationFilter(range, testBrandIds, now);
    const youngFrom = onTheWaySince(now);
    const ownerOf = new Set(businesses.flatMap(({ owner }) => owner?.id ?? []));
    const [sources, methods, previous, ownerIds] = await Promise.all([
      this.registrations.countByOrigin(everyone),
      this.registrations.countByMethod(everyone),
      range.previous &&
        this.registrations.count(
          registrationFilter(range.previous, testBrandIds, now),
        ),
      this.registrations.among({ ...everyone, invited: false }, [...ownerOf]),
    ]);
    const alone = withoutBusinessFilter(everyone, ownerIds);
    const [withoutBusiness, young] = await Promise.all([
      this.registrations.count(alone),
      this.registrations.count({
        ...alone,
        createdFrom: (youngFrom > range.from
          ? youngFrom
          : range.from
        ).toISOString(),
      }),
    ]);
    const total = sources.reduce((sum, { count }) => sum + count, 0);
    const newcomers = new Set(ownerIds);
    return {
      registrations: { current: total, previous },
      invited: invitedOf(sources),
      ownerIds,
      sources: slices(sources),
      methods: slices(methods),
      journey: newcomerJourney(
        businesses.filter(({ owner }) => owner && newcomers.has(owner.id)),
        { withoutBusiness, young },
        now,
      ),
    };
  }

  /** «Работают» now, before the period and week by week. */
  private async work({ now, range, businesses, living }: AnalyticsScope) {
    const starts = weekStarts(TimeUtils.zonedDateStr(now, ZONE), WORKING_WEEKS);
    const sundayOf = (start: string) => TimeUtils.addDaysStr(start, 6);
    const dayBefore = TimeUtils.addDaysStr(range.firstDay, -1);
    const pastWeeks = starts.slice(0, -1);
    const byDay = await this.activity.workingBrandIdsByDay([
      ...pastWeeks.map(sundayOf),
      dayBefore,
    ]);
    /** At the end of a past day. */
    const workingOn = (day: string) => {
      const end = TimeUtils.zonedDateStart(TimeUtils.addDaysStr(day, 1), ZONE);
      const ids = new Set(byDay.get(day));
      return idsOf(
        byActivity(businesses.filter(livedAt(end))).filter(({ id }) =>
          ids.has(id),
        ),
      );
    };
    const working = idsOf(byActivity(living.filter(isWorking)));
    const weeks = workingWeeks(starts, [
      ...pastWeeks.map((start) => workingOn(sundayOf(start))),
      working,
    ]);
    const lists: AnalyticsLists = { [listKey(Metric.WORKING)]: working };
    for (const week of weeks) {
      lists[listKey(Metric.WEEK_WORKING, week.weekStart)] = week.working;
      lists[listKey(Metric.WEEK_STARTED, week.weekStart)] = week.started;
      lists[listKey(Metric.WEEK_STOPPED, week.weekStart)] = week.stopped;
    }
    return {
      lists,
      weeks: weeks.map(({ weekStart }) => ({ weekStart })),
      working: {
        current: working.length,
        previous: range.previous && workingOn(dayBefore).length,
      },
    };
  }
}
