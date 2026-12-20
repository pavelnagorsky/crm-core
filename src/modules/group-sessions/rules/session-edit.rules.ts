import { GroupSession, Prisma } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { GroupSeriesChangeKind } from '../enums/group-series-change-kind.enum.js';
import { GroupSessionChangeKind } from '../enums/group-session-change-kind.enum.js';
import { SessionChange } from '../interfaces/session-change.interface.js';
import { SessionEditPlan } from '../interfaces/session-edit-plan.interface.js';
import { SessionScopeRows } from '../interfaces/session-scope-rows.interface.js';
import { seriesDates, sessionInterval } from './series-dates.rules.js';

const MINUTE_MS = 60_000;

/**
 * What an edit does (docs/companies-groups-tech.md, 6.1): every session keeps its own day; with new
 * weekdays or a new last day the sessions out of the rule are dropped and the new days are added up
 * to the day the series is generated to. `closedDates` are skipped, as by the generator.
 */
export function planSessionEdit(
  { session, series, sessions }: SessionScopeRows,
  change: SessionChange,
  timezone: string,
  now: Date,
  closedDates: ReadonlySet<string>,
): SessionEditPlan {
  const dayOf = (item: GroupSession) =>
    item.seriesDate
      ? TimeUtils.dateOnlyStr(item.seriesDate)
      : TimeUtils.zonedDateStr(item.startAt, timezone);
  const from = dayOf(session);
  const rule = series && {
    weekdays: change.weekdays ?? series.weekdays,
    startsOn: from,
    endsOn:
      change.endsOn === undefined
        ? series.endsOn && TimeUtils.dateOnlyStr(series.endsOn)
        : change.endsOn,
  };
  const ruleChanged =
    change.weekdays !== undefined || change.endsOn !== undefined;
  const ruledDates = new Set(
    rule && ruleChanged
      ? seriesDates(
          rule,
          from,
          [from, ...sessions.map(dayOf), TimeUtils.dateOnlyStr(series.generatedUntil)].reduce(
            (last, day) => (day > last ? day : last),
          ),
        )
      : sessions.map(dayOf),
  );
  const kept = sessions.filter((item) => ruledDates.has(dayOf(item)));
  return {
    changed: kept.flatMap((item) => {
      const next = editedSession(item, change, timezone);
      const kinds = changeKinds(item, next);
      return kinds.length > 0 ? [{ session: item, next, kinds }] : [];
    }),
    dropped: sessions.filter((item) => !ruledDates.has(dayOf(item))),
    added: series
      ? addedDays(ruledDates, new Set(sessions.map(dayOf)), closedDates).flatMap(
          (date) => {
            if (change.weekdays === undefined) return [];
            const interval = sessionInterval(
              date,
              change.startMinute ?? series.startMinute,
              change.durationMinutes ?? series.durationMinutes,
              timezone,
            );
            return interval.startAt > now
              ? [
                  {
                    ...interval,
                    staffId: change.staffId ?? series.staffId,
                    seats: change.seats ?? series.seats,
                    seriesDate: date,
                  },
                ]
              : [];
          },
        )
      : [],
    series: series && seriesPlan(series, change),
  };
}

function addedDays(
  ruled: ReadonlySet<string>,
  existing: ReadonlySet<string>,
  closed: ReadonlySet<string>,
): string[] {
  return [...ruled].filter((date) => !existing.has(date) && !closed.has(date));
}

function editedSession(
  session: GroupSession,
  change: SessionChange,
  timezone: string,
): SessionEditPlan['changed'][number]['next'] {
  const interval =
    change.startMinute === undefined && change.durationMinutes === undefined
      ? { startAt: session.startAt, endAt: session.endAt }
      : sessionInterval(
          TimeUtils.zonedDateStr(session.startAt, timezone),
          change.startMinute ??
            TimeUtils.dateToMinutes(session.startAt, timezone),
          change.durationMinutes ??
            (session.endAt.getTime() - session.startAt.getTime()) / MINUTE_MS,
          timezone,
        );
  return {
    ...interval,
    staffId: change.staffId ?? session.staffId,
    seats: change.seats ?? session.seats,
  };
}

function changeKinds(
  session: GroupSession,
  next: SessionEditPlan['changed'][number]['next'],
): GroupSessionChangeKind[] {
  const kinds: GroupSessionChangeKind[] = [];
  if (
    next.startAt.getTime() !== session.startAt.getTime() ||
    next.endAt.getTime() !== session.endAt.getTime()
  )
    kinds.push(GroupSessionChangeKind.TIME);
  if (next.staffId !== session.staffId) kinds.push(GroupSessionChangeKind.STAFF);
  if (next.seats !== session.seats) kinds.push(GroupSessionChangeKind.SEATS);
  return kinds;
}

/** The fields of the rule that change; null when none does. */
function seriesPlan(
  series: NonNullable<SessionScopeRows['series']>,
  change: SessionChange,
): SessionEditPlan['series'] {
  const kinds: GroupSeriesChangeKind[] = [];
  const data: Prisma.GroupSeriesUncheckedUpdateInput = {};
  const { startMinute, durationMinutes, staffId, seats, weekdays, endsOn } =
    change;
  if (
    (startMinute !== undefined && startMinute !== series.startMinute) ||
    (durationMinutes !== undefined &&
      durationMinutes !== series.durationMinutes)
  ) {
    kinds.push(GroupSeriesChangeKind.TIME);
    Object.assign(data, { startMinute, durationMinutes });
  }
  if (staffId !== undefined && staffId !== series.staffId) {
    kinds.push(GroupSeriesChangeKind.STAFF);
    data.staffId = staffId;
  }
  if (seats !== undefined && seats !== series.seats) {
    kinds.push(GroupSeriesChangeKind.SEATS);
    data.seats = seats;
  }
  if (weekdays !== undefined) {
    const sorted = [...weekdays].sort((a, b) => a - b);
    if (sorted.join() !== series.weekdays.join()) {
      kinds.push(GroupSeriesChangeKind.WEEKDAYS);
      data.weekdays = sorted;
    }
  }
  if (endsOn !== undefined) {
    const current = series.endsOn && TimeUtils.dateOnlyStr(series.endsOn);
    if (endsOn !== current) {
      kinds.push(GroupSeriesChangeKind.ENDS_ON);
      data.endsOn = endsOn === null ? null : TimeUtils.dateOnly(endsOn);
      // Sessions past the new last day are gone: a later last day makes them again.
      if (
        endsOn !== null &&
        endsOn < TimeUtils.dateOnlyStr(series.generatedUntil)
      )
        data.generatedUntil = TimeUtils.dateOnly(endsOn);
    }
  }
  return kinds.length > 0 ? { kinds, data } : null;
}
