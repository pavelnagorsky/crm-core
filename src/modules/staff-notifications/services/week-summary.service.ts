import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Location } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { periodText } from '../../../shared/time/date-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AccessService } from '../../access/services/access.service.js';
import { SubscriptionAccessService } from '../../billing/subscriptions/services/subscription-access.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffWeekSummaryNotification } from '../../notifications/messages/staff-week-summary.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UserService } from '../../user/services/user.service.js';
import { WeekSummaryLocation } from '../interfaces/week-summary-location.interface.js';
import { isEmptyWeek, weekSummaryData } from '../rules/week-summary-email.rules.js';
import { dueBrands } from '../rules/week-summary-schedule.rules.js';
import { StaffDailyCardAccess } from './staff-daily-card-access.service.js';
import { WeekSummaryReader } from './week-summary-reader.service.js';
import { WeekSummaryRunService } from './week-summary-run.service.js';

/** «Итоги недели»: one letter a person and a brand on Monday, about the locations they see and have on. */
@Injectable()
export class WeekSummaryService {
  private readonly logger = new Logger(WeekSummaryService.name);
  private readonly frontendDomain: string;

  constructor(
    private readonly locations: LocationService,
    private readonly brands: BrandService,
    private readonly subscriptions: SubscriptionAccessService,
    private readonly access: AccessService,
    private readonly recipients: StaffDailyCardAccess,
    private readonly users: UserService,
    private readonly reader: WeekSummaryReader,
    private readonly runs: WeekSummaryRunService,
    private readonly notifications: NotificationsService,
    config: ConfigService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  /** Sends what is due and not sent yet; a brand that failed is tried again by the next run of the day. */
  async send(now: Date): Promise<number> {
    const due = dueBrands(
      await this.locations.listInTimezones(
        await this.locations.activeTimezones(),
      ),
      now,
    );
    const mondays = [...new Set(due.map(({ monday }) => monday))];
    const done = new Map(
      await Promise.all(
        mondays.map(
          async (monday) =>
            [
              monday,
              await this.runs.done(
                due
                  .filter((item) => item.monday === monday)
                  .map(({ brandId }) => brandId),
                monday,
              ),
            ] as const,
        ),
      ),
    );
    let count = 0;
    for (const { brandId, monday } of due) {
      if (done.get(monday)?.has(brandId)) continue;
      try {
        count += await this.sendBrand(brandId, monday, now);
      } catch (error) {
        this.logger.error(
          `Week summary failed: brandId=${brandId} monday=${monday}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    return count;
  }

  private async sendBrand(
    brandId: string,
    monday: string,
    now: Date,
  ): Promise<number> {
    // Not marked as done: a brand that pays during the day still gets its letter.
    if ((await this.subscriptions.state(brandId, now)).view.isBlocked) return 0;
    const [locations, brandName] = await Promise.all([
      this.locations.listByBrand(brandId),
      this.brands.findName(brandId),
    ]);
    if (!locations.length || !brandName) return 0;
    const seen = await this.locationsByUser(locations);
    const people = (await this.users.findAccessParticipants([...seen.keys()]))
      .flatMap(({ id, email }) => (email ? [{ id, email }] : []));
    const weeks = await this.weeks(
      locations.filter(({ id }) =>
        people.some((person) => seen.get(person.id)!.has(id)),
      ),
      monday,
    );
    const letters = people.flatMap((person) => {
      const own = weeks.filter(({ locationId }) =>
        seen.get(person.id)!.has(locationId),
      );
      if (isEmptyWeek(own)) return [];
      return new StaffWeekSummaryNotification(
        weekSummaryData({
          recipientEmail: person.email,
          brandId,
          brandName,
          locations: own,
          severalLocations: locations.length > 1,
          periodLabel: periodText(
            TimeUtils.addDaysStr(monday, -7),
            monday,
            locations[0].timezone,
            now,
          ),
          frontendDomain: this.frontendDomain,
        }),
      );
    });
    const sent = await this.runs.finish(brandId, monday, async (tx) => {
      for (const letter of letters)
        await this.notifications.enqueue(letter, tx);
    });
    return sent ? letters.length : 0;
  }

  /** Who gets a letter, and about which locations. */
  private async locationsByUser(
    locations: readonly Location[],
  ): Promise<Map<string, Set<string>>> {
    const result = new Map<string, Set<string>>();
    for (const { id } of locations) {
      const readers = await this.access.staffNotificationReaders(id);
      const wanted = await this.recipients.wanting(
        [...readers.keys()],
        id,
        'weekSummary',
      );
      for (const userId of wanted)
        result.set(userId, (result.get(userId) ?? new Set()).add(id));
    }
    return result;
  }

  /** One location after another: a big network must not take the whole connection pool. */
  private async weeks(
    locations: readonly Location[],
    monday: string,
  ): Promise<WeekSummaryLocation[]> {
    const result: WeekSummaryLocation[] = [];
    for (const location of locations)
      result.push(await this.reader.read(location, monday));
    return result;
  }
}
