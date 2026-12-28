import { AiFeature } from '@prisma/client';
import { EmailHealthStatus } from '../../notifications/enums/email-health-status.enum.js';
import { ALERT_RULES } from '../constants/alert-rows.constants.js';
import { HealthMetric } from '../enums/health-metric.enum.js';
import { GrafanaRule } from '../interfaces/grafana-rule.interface.js';
import { HealthMetrics } from '../interfaces/health-metrics.type.js';
import { HealthSources } from '../interfaces/health-sources.interface.js';

export const NOW = new Date('2026-12-27T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const seconds = (date: Date) => date.getTime() / 1000;

/** A quiet rule of Grafana 13.2.6. */
export function rule(
  uid: string,
  over: Partial<GrafanaRule> = {},
): GrafanaRule {
  return {
    uid,
    name: uid,
    state: 'inactive',
    health: 'ok',
    lastEvaluation: ago(30_000).toISOString(),
    labels: { severity: 'critical' },
    alerts: [],
    intervalSeconds: 60,
    ...over,
  };
}

export function quietRules(
  ...changed: (Partial<GrafanaRule> & { uid: string })[]
): GrafanaRule[] {
  return Object.keys(ALERT_RULES).map((uid) =>
    rule(
      uid,
      changed.find((item) => item.uid === uid),
    ),
  );
}

export const healthyMetrics = (): HealthMetrics => ({
  [HealthMetric.SCRAPED_AT]: seconds(ago(15_000)),
  [HealthMetric.RESPONSE_SECONDS]: 0.0421,
  [HealthMetric.BOOKING_REQUESTS]: 12.3,
  [HealthMetric.BOOKING_SUCCESSES]: 11.8,
  [HealthMetric.CRON_SUCCESS_AT]: seconds(ago(60_000)),
  [HealthMetric.JOBS_WAITING]: 2,
  [HealthMetric.JOBS_STUCK]: 0,
  [HealthMetric.DB_CONNECTIONS]: 14,
  [HealthMetric.DB_CONNECTIONS_MAX]: 100,
  [HealthMetric.NODE_UP]: 1,
  [HealthMetric.MEMORY_PERCENT]: 61.7,
  [HealthMetric.DISK_PERCENT]: 40.2,
  [HealthMetric.BACKUP_AT]: seconds(ago(3_600_000)),
});

export const healthySources = (): HealthSources => ({
  database: true,
  redis: true,
  lastBookingAt: ago(3_600_000),
  email: {
    health: {
      status: EmailHealthStatus.OK,
      consecutiveFailures: 0,
      lastSentAt: ago(60_000),
      lastFailureAt: null,
      lastError: null,
    },
    sent: 5,
    failed: 0,
    lastSentAt: ago(60_000),
  },
  codes: { sent: 3, failed: 0, latest: [], lastSentAt: ago(60_000) },
  salonSms: { sent: 7, failed: 0, failingSalons: 0, lastSentAt: null },
  aiEnabled: true,
  aiSpending: [
    {
      feature: AiFeature.TEAM_ASSISTANT,
      cost: 1.234,
      limit: 10,
      unpaidShare: 0.5,
      paidShare: 1,
    },
  ],
  assistant: { answered: 20, failed: 0, lastAnswerAt: ago(60_000) },
});
