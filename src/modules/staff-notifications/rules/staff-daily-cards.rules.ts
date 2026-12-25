import { TimeUtils } from '../../../shared/time/time.utils.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardDraft } from '../../telegram/interfaces/telegram-card-draft.interface.js';
import { StaffDaySummaryCardPayload } from '../interfaces/staff-day-summary-card-payload.interface.js';
import { StaffTomorrowCardPayload } from '../interfaces/staff-tomorrow-card-payload.interface.js';

/** The schedule of tomorrow comes in this hour of the location. */
export const TOMORROW_HOUR = 20;
/** The totals of the day come in this one, after the bookings of a usual evening. */
export const DAY_SUMMARY_HOUR = 22;

/** Zones where the hour goes on now: any run of the hour finds them, so a missed run is made up by the next. */
export function timezonesAtHour(
  timezones: readonly string[],
  hour: number,
  now: Date,
): string[] {
  return timezones.filter(
    (timezone) => TimeUtils.toZonedParts(now, timezone).hour === hour,
  );
}

/** The day after the current one of the zone. */
export function tomorrowOf(now: Date, timezone: string): string {
  return TimeUtils.addDaysStr(TimeUtils.zonedDateStr(now, timezone), 1);
}

export function tomorrowDraft(input: {
  linkId: string;
  brandId: string;
  timezone: string;
  now: Date;
}): TelegramCardDraft {
  const { linkId, brandId, timezone, now } = input;
  const day = tomorrowOf(now, timezone);
  const payload: StaffTomorrowCardPayload = { day, timezone };
  return {
    ...dailyDraft(now, timezone),
    linkId,
    kind: TelegramCardKind.TOMORROW,
    dedupeKey: `${linkId}:tomorrow:${brandId}:${day}:${timezone}`,
    brandId,
    locationId: null,
    payload: { ...payload },
  };
}

export function daySummaryDraft(input: {
  linkId: string;
  brandId: string;
  locationId: string;
  timezone: string;
  now: Date;
}): TelegramCardDraft {
  const { linkId, brandId, locationId, timezone, now } = input;
  const day = TimeUtils.zonedDateStr(now, timezone);
  const payload: StaffDaySummaryCardPayload = { day };
  return {
    ...dailyDraft(now, timezone),
    linkId,
    kind: TelegramCardKind.DAY_SUMMARY,
    dedupeKey: `${linkId}:day-summary:${locationId}:${day}`,
    brandId,
    locationId,
    payload: { ...payload },
  };
}

/** With a sound, and not after midnight: «завтра» and «сегодня» are other days then. */
function dailyDraft(now: Date, timezone: string) {
  return {
    bookingId: null,
    sourceId: null,
    silent: false,
    sendAt: now,
    expiresAt: TimeUtils.zonedDateStart(tomorrowOf(now, timezone), timezone),
  };
}
