import { Injectable, Logger } from '@nestjs/common';
import { Location } from '@prisma/client';
import { AccessService } from '../../access/services/access.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { StaffScheduleService } from '../../staff/services/staff-schedule.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { TelegramCardDraft } from '../../telegram/interfaces/telegram-card-draft.interface.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { TelegramSettings } from '../../telegram/services/telegram-settings.service.js';
import {
  DAY_SUMMARY_HOUR,
  daySummaryDraft,
  TOMORROW_HOUR,
  timezonesAtHour,
  tomorrowDraft,
  tomorrowOf,
} from '../rules/staff-daily-cards.rules.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';
import { StaffNotificationService } from './staff-notification.service.js';
import { StaffDailyCardAccess } from './staff-daily-card-access.service.js';

type DailyLocation = Pick<Location, 'id' | 'brandId' | 'timezone'>;

/**
 * Who gets the two daily messages of the bot. The `dedupeKey` of a card makes a repeated run create nothing; what the
 * message says and whether it still may is decided by its builder when it is sent.
 */
@Injectable()
export class StaffDailyCardsService {
  private readonly logger = new Logger(StaffDailyCardsService.name);

  constructor(
    private readonly locations: LocationService,
    private readonly schedule: StaffScheduleService,
    private readonly staff: StaffService,
    private readonly access: AccessService,
    private readonly daily: StaffDailyCardAccess,
    private readonly cards: TelegramCardsService,
    private readonly rows: StaffNotificationService,
    private readonly reader: StaffNoticeReader,
    private readonly settings: TelegramSettings,
  ) {}

  /** At 20:00: people with a shift tomorrow, one card for the locations of a brand in one zone. */
  sendTomorrow(now: Date): Promise<number> {
    return this.send(TOMORROW_HOUR, now, async (location) => {
      const day = tomorrowOf(now, location.timezone);
      const members = await this.staff.listInLocation(
        location.id,
        StaffScope.PERFORMERS,
      );
      const drafts = await this.missing(
        members.flatMap((member) => member.userId ?? []),
        (linkId) => tomorrowDraft({ ...location, linkId, now }),
      );
      const shifts = await this.schedule.effectiveShifts(
        location.id,
        day,
        day,
        {
          staffIds: members
            .filter(({ userId }) => userId && drafts.has(userId))
            .map(({ id }) => id),
        },
      );
      const working = new Set(shifts.map((shift) => shift.staffId));
      const wanted = await this.daily.wanting(
        [
          ...new Set(
            members
              .filter(({ id }) => working.has(id))
              .flatMap(({ userId }) => userId ?? []),
          ),
        ],
        location.id,
        'tomorrowSchedule',
      );
      return wanted.map((userId) => drafts.get(userId)!);
    });
  }

  /** At 22:00: people who see the revenue of a location that worked today. */
  sendDaySummaries(now: Date): Promise<number> {
    return this.send(DAY_SUMMARY_HOUR, now, async (location) => {
      const readers = await this.access.staffNotificationReaders(location.id);
      const drafts = await this.missing([...readers.keys()], (linkId) =>
        daySummaryDraft({ ...location, linkId, locationId: location.id, now }),
      );
      const wanted = await this.daily.wanting(
        [...drafts.keys()],
        location.id,
        'daySummary',
      );
      return wanted.map((userId) => drafts.get(userId)!);
    });
  }

  /** Cards of the connected people who do not have theirs yet: the hour is run four times. */
  private async missing(
    userIds: string[],
    draftOf: (linkId: string) => TelegramCardDraft,
  ): Promise<Map<string, TelegramCardDraft>> {
    const links = await this.cards.liveLinks([...new Set(userIds)]);
    const drafts = [...links].map(
      ([userId, { linkId }]) => [userId, draftOf(linkId)] as const,
    );
    const taken = await this.reader.takenCardKeys(
      drafts.flatMap(([, { dedupeKey }]) => dedupeKey ?? []),
    );
    return new Map(
      drafts.filter(([, { dedupeKey }]) => !dedupeKey || !taken.has(dedupeKey)),
    );
  }

  private async send(
    hour: number,
    now: Date,
    draftsOf: (location: DailyLocation) => Promise<TelegramCardDraft[]>,
  ): Promise<number> {
    if (!this.settings.enabled) return 0;
    const timezones = timezonesAtHour(
      await this.locations.activeTimezones(),
      hour,
      now,
    );
    let count = 0;
    for (const location of await this.locations.listInTimezones(timezones))
      try {
        const drafts = await draftsOf(location);
        if (!drafts.length) continue;
        count += await this.rows.transaction((tx) =>
          this.cards.create(drafts, tx),
        );
      } catch (error) {
        this.logger.error(
          `Daily cards failed: hour=${hour} locationId=${location.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    return count;
  }
}
