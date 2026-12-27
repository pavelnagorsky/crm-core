import { AiFeature, PhoneCodeSmsStatus } from '@prisma/client';
import { EmailHealthStatus } from '../../notifications/enums/email-health-status.enum.js';
import {
  AI_FAILED_DOWN_SHARE,
  AI_FAILED_MIN,
  AI_FAILED_WARNING_SHARE,
  BACKUP_FRESH_MS,
  CRON_FRESH_MS,
  LAST_SUCCESS_MS,
  SCRAPE_FRESH_MS,
  SMS_CODES_FAILED_IN_ROW,
  SMS_FAILING_SALONS,
} from '../constants/health.constants.js';
import { HealthMetric } from '../enums/health-metric.enum.js';
import { HealthProblemCode } from '../enums/health-problem-code.enum.js';
import { HealthStatus } from '../enums/health-status.enum.js';
import { HealthCheck } from '../interfaces/health-check.interface.js';
import { HealthFacts } from '../interfaces/health-facts.type.js';
import { HealthMetrics } from '../interfaces/health-metrics.type.js';
import { HealthProblem } from '../interfaces/health-problem.interface.js';
import { HealthSources } from '../interfaces/health-sources.interface.js';
import { worstStatus } from './worst-status.js';

/*
 * The positive check of every row: «Работает» only when something confirms it. A check of Grafana metrics only
 * confirms - what is broken there is the matter of the alerts.
 */

export function siteCheck(metrics: HealthMetrics, now: Date): HealthCheck {
  const scrapedAt = instant(metrics[HealthMetric.SCRAPED_AT]);
  const response = metrics[HealthMetric.RESPONSE_SECONDS];
  return confirmed(fresh(scrapedAt, SCRAPE_FRESH_MS, now), scrapedAt, {
    responseMs: rounded(response == null ? response : response * 1000),
  });
}

/** Without requests for a day the row follows «Сайт и кабинет»; requests with no successful one are a problem. */
export function bookingCheck(
  metrics: HealthMetrics,
  lastBookingAt: Date | null | undefined,
  site: HealthCheck,
  now: Date,
): HealthCheck {
  const total = metrics[HealthMetric.BOOKING_REQUESTS];
  const successes = metrics[HealthMetric.BOOKING_SUCCESSES];
  // The key is missing: Prometheus did not answer. `null`: it has no requests to count.
  const answered = total !== undefined && successes !== undefined;
  const requests = Math.round(total ?? 0);
  const values = {
    lastBookingAt: lastBookingAt?.toISOString(),
    requests24h: answered ? requests : undefined,
  };
  if (!answered) return confirmed(false, null, values);
  if (Math.round(successes ?? 0) > 0) return confirmed(true, now, values);
  if (requests > 0) {
    return {
      status: HealthStatus.WARNING,
      confirmedAt: null,
      facts: facts(values),
      problems: [
        problem(HealthProblemCode.BOOKING_FAILING, null, {
          requests24h: requests,
        }),
      ],
    };
  }
  const siteOk = site.status === HealthStatus.OK;
  return confirmed(siteOk, siteOk ? site.confirmedAt : null, values);
}

export function jobsCheck(metrics: HealthMetrics, now: Date): HealthCheck {
  const successAt = instant(metrics[HealthMetric.CRON_SUCCESS_AT]);
  return confirmed(fresh(successAt, CRON_FRESH_MS, now), successAt, {
    waiting: rounded(metrics[HealthMetric.JOBS_WAITING]),
    stuck: rounded(metrics[HealthMetric.JOBS_STUCK]),
  });
}

export function databaseCheck(
  { database, redis }: HealthSources,
  metrics: HealthMetrics,
  now: Date,
): HealthCheck {
  const problems: HealthProblem[] = [];
  if (!database) problems.push(problem(HealthProblemCode.DATABASE_UNREACHABLE));
  if (redis === false)
    problems.push(problem(HealthProblemCode.REDIS_UNREACHABLE));
  return {
    status: !database
      ? HealthStatus.DOWN
      : redis === false
        ? HealthStatus.WARNING
        : redis === undefined
          ? HealthStatus.NO_DATA
          : HealthStatus.OK,
    confirmedAt: database ? now : null,
    facts: facts({
      connectionsUsed: rounded(metrics[HealthMetric.DB_CONNECTIONS]),
      connectionsMax: rounded(metrics[HealthMetric.DB_CONNECTIONS_MAX]),
    }),
    problems,
  };
}

export function emailCheck({ email }: HealthSources): HealthCheck {
  if (!email) return confirmed(false, null, {});
  const { health, lastSentAt, sent, failed } = email;
  const [status, code] = {
    [EmailHealthStatus.OK]: [HealthStatus.OK],
    [EmailHealthStatus.IDLE]: [HealthStatus.NO_DATA],
    [EmailHealthStatus.DEGRADED]: [
      HealthStatus.WARNING,
      HealthProblemCode.EMAIL_SOME_FAILING,
    ],
    [EmailHealthStatus.DOWN]: [
      HealthStatus.DOWN,
      HealthProblemCode.EMAIL_NOT_SENDING,
    ],
  }[health.status] as [HealthStatus, HealthProblemCode?];
  return {
    status,
    confirmedAt: lastSentAt,
    facts: facts({
      lastSentAt: lastSentAt?.toISOString(),
      sent24h: sent,
      failed24h: failed,
    }),
    problems: code
      ? [problem(code, health.lastFailureAt, { failed24h: failed })]
      : [],
  };
}

/** Codes of Klendo and failures at many salons at once; one salon's own trouble is only named. */
export function smsCheck(
  { codes, salonSms }: HealthSources,
  now: Date,
): HealthCheck {
  const lastSentAt = latest(
    codes?.lastSentAt ?? null,
    salonSms?.lastSentAt ?? null,
  );
  // With one source silent the other still tells its problem, but confirms nothing.
  const complete = !!codes && !!salonSms;
  const problems: HealthProblem[] = [];
  let status =
    complete && fresh(lastSentAt, LAST_SUCCESS_MS, now)
      ? HealthStatus.OK
      : HealthStatus.NO_DATA;
  if (
    codes &&
    codes.latest.length >= SMS_CODES_FAILED_IN_ROW &&
    codes.latest
      .slice(0, SMS_CODES_FAILED_IN_ROW)
      .every((sms) => sms === PhoneCodeSmsStatus.FAILED)
  ) {
    status = HealthStatus.DOWN;
    problems.push(
      problem(HealthProblemCode.SMS_CODES_FAILING, null, {
        failed24h: codes.failed,
      }),
    );
  }
  if (salonSms && salonSms.failingSalons >= SMS_FAILING_SALONS) {
    status = worstStatus(status, HealthStatus.WARNING);
    problems.push(
      problem(HealthProblemCode.SMS_SALONS_FAILING, null, {
        salons: salonSms.failingSalons,
      }),
    );
  }
  return {
    status,
    confirmedAt: lastSentAt,
    facts: facts({
      lastSentAt: lastSentAt?.toISOString(),
      sent24h: complete ? codes.sent + salonSms.sent : undefined,
      failed24h: complete ? codes.failed + salonSms.failed : undefined,
      salonsFailing: salonSms?.failingSalons,
    }),
    problems,
  };
}

export function aiCheck(
  { aiEnabled, aiSpending, assistant }: HealthSources,
  now: Date,
): HealthCheck {
  const problems: HealthProblem[] = [];
  let status =
    aiEnabled &&
    aiSpending &&
    fresh(assistant?.lastAnswerAt ?? null, LAST_SUCCESS_MS, now)
      ? HealthStatus.OK
      : HealthStatus.NO_DATA;
  for (const { feature, cost, limit, unpaidShare, paidShare } of aiSpending ??
    []) {
    // A zero limit is the AI switched off by an administrator.
    if (!limit || cost < limit * unpaidShare) continue;
    const stopped = cost >= limit * paidShare;
    status = worstStatus(
      status,
      stopped ? HealthStatus.DOWN : HealthStatus.WARNING,
    );
    problems.push(
      problem(
        stopped
          ? HealthProblemCode.AI_LIMIT_REACHED
          : HealthProblemCode.AI_PARTLY_PAUSED,
        null,
        { feature, spentUsd: money(cost), limitUsd: money(limit) },
      ),
    );
  }
  const { answered, failed = 0 } = assistant ?? {};
  const share = failed / ((answered ?? 0) + failed);
  if (failed >= AI_FAILED_MIN && share >= AI_FAILED_WARNING_SHARE) {
    status = worstStatus(
      status,
      share >= AI_FAILED_DOWN_SHARE ? HealthStatus.DOWN : HealthStatus.WARNING,
    );
    problems.push(
      problem(HealthProblemCode.AI_ANSWERS_FAILING, null, {
        failed24h: failed,
        percent: Math.round(share * 100),
      }),
    );
  }
  const spent = (feature: AiFeature) =>
    aiSpending?.find((day) => day.feature === feature);
  const team = spent(AiFeature.TEAM_ASSISTANT);
  const client = spent(AiFeature.CLIENT_BOOKING);
  return {
    status,
    confirmedAt: assistant?.lastAnswerAt ?? null,
    facts: facts({
      spentUsd: team && money(team.cost),
      limitUsd: team && money(team.limit),
      clientSpentUsd: client && money(client.cost),
      clientLimitUsd: client && money(client.limit),
      answered24h: aiSpending && answered,
      failed24h: aiSpending && assistant?.failed,
    }),
    problems,
  };
}

export function backupsCheck(metrics: HealthMetrics, now: Date): HealthCheck {
  const backupAt = instant(metrics[HealthMetric.BACKUP_AT]);
  return confirmed(fresh(backupAt, BACKUP_FRESH_MS, now), backupAt, {
    lastBackupAt: backupAt?.toISOString(),
  });
}

export function serverCheck(metrics: HealthMetrics, now: Date): HealthCheck {
  const up = metrics[HealthMetric.NODE_UP] === 1;
  return confirmed(up, up ? now : null, {
    memoryPercent: rounded(metrics[HealthMetric.MEMORY_PERCENT]),
    diskPercent: rounded(metrics[HealthMetric.DISK_PERCENT]),
  });
}

function confirmed(
  ok: boolean,
  confirmedAt: Date | null,
  values: Record<string, string | number | undefined>,
): HealthCheck {
  return {
    status: ok ? HealthStatus.OK : HealthStatus.NO_DATA,
    confirmedAt,
    facts: facts(values),
    problems: [],
  };
}

function problem(
  code: HealthProblemCode,
  since: Date | null = null,
  params: HealthFacts = {},
): HealthProblem {
  return { code, since, params };
}

/** A fact without data has no key. */
function facts(
  values: Record<string, string | number | undefined>,
): HealthFacts {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  ) as HealthFacts;
}

function rounded(value: number | null | undefined): number | undefined {
  return value == null ? undefined : Math.round(value);
}

function money(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Seconds since the epoch of a metric. */
function instant(seconds: number | null | undefined): Date | null {
  return seconds ? new Date(seconds * 1000) : null;
}

function fresh(at: Date | null, maxAgeMs: number, now: Date): boolean {
  return !!at && now.getTime() - at.getTime() <= maxAgeMs;
}

function latest(a: Date | null, b: Date | null): Date | null {
  if (!a || !b) return a ?? b;
  return a > b ? a : b;
}
