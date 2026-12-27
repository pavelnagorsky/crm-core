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

/** Without requests for a day the row follows «Сайт и кабинет». */
export function bookingCheck(
  metrics: HealthMetrics,
  lastBookingAt: Date | null | undefined,
  site: HealthCheck,
  now: Date,
): HealthCheck {
  const value = metrics[HealthMetric.BOOKING_REQUESTS];
  const requests = Math.round(value ?? 0);
  const facts = {
    lastBookingAt: lastBookingAt?.toISOString(),
    requests24h: rounded(value === null ? 0 : value),
  };
  // The key is missing: Prometheus did not answer.
  if (value === undefined) return confirmed(false, null, facts);
  if (requests > 0) return confirmed(true, now, facts);
  return confirmed(site.status === HealthStatus.OK, site.confirmedAt, facts);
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
  if (!codes || !salonSms) return confirmed(false, null, {});
  const lastSentAt = latest(codes.lastSentAt, salonSms.lastSentAt);
  const problems: HealthProblem[] = [];
  let status = fresh(lastSentAt, LAST_SUCCESS_MS, now)
    ? HealthStatus.OK
    : HealthStatus.NO_DATA;
  const codesFailing =
    codes.latest.length >= SMS_CODES_FAILED_IN_ROW &&
    codes.latest
      .slice(0, SMS_CODES_FAILED_IN_ROW)
      .every((sms) => sms === PhoneCodeSmsStatus.FAILED);
  if (codesFailing) {
    status = HealthStatus.DOWN;
    problems.push(
      problem(HealthProblemCode.SMS_CODES_FAILING, null, {
        failed24h: codes.failed,
      }),
    );
  }
  if (salonSms.failingSalons >= SMS_FAILING_SALONS) {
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
      sent24h: codes.sent + salonSms.sent,
      failed24h: codes.failed + salonSms.failed,
      salonsFailing: salonSms.failingSalons,
    }),
    problems,
  };
}

export function aiCheck(
  { aiEnabled, aiSpending, assistant }: HealthSources,
  now: Date,
): HealthCheck {
  if (!aiSpending || !assistant) return confirmed(false, null, {});
  const problems: HealthProblem[] = [];
  let status =
    aiEnabled && fresh(assistant.lastAnswerAt, LAST_SUCCESS_MS, now)
      ? HealthStatus.OK
      : HealthStatus.NO_DATA;
  for (const { feature, cost, limit, unpaidShare, paidShare } of aiSpending) {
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
  const { answered, failed } = assistant;
  const share = failed / (answered + failed);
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
    aiSpending.find((day) => day.feature === feature);
  const team = spent(AiFeature.TEAM_ASSISTANT);
  const client = spent(AiFeature.CLIENT_BOOKING);
  return {
    status,
    confirmedAt: assistant.lastAnswerAt,
    facts: facts({
      spentUsd: team && money(team.cost),
      limitUsd: team && money(team.limit),
      clientSpentUsd: client && money(client.cost),
      clientLimitUsd: client && money(client.limit),
      answered24h: answered,
      failed24h: failed,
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
