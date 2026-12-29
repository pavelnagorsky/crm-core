import { TimeUtils } from '../../../shared/time/time.utils.js';

/** The instants of one repeat: the series' wall time on that day, with the series' length. */
export function occurrenceInterval(
  series: { startDateTime: Date; endDateTime: Date },
  day: string,
  timezone: string,
): { startDateTime: Date; endDateTime: Date } {
  const { hour, minute } = TimeUtils.toZonedParts(
    series.startDateTime,
    timezone,
  );
  const startDateTime = TimeUtils.localToUtc(
    `${day}T${TimeUtils.minutesToHHmm(hour * 60 + minute)}:00`,
    timezone,
  );
  const length = series.endDateTime.getTime() - series.startDateTime.getTime();
  return {
    startDateTime,
    endDateTime: new Date(startDateTime.getTime() + length),
  };
}
