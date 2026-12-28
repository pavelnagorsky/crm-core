import { HealthRowKey } from '../enums/health-row-key.enum.js';
import { GrafanaRule } from '../interfaces/grafana-rule.interface.js';
import { HealthCheck } from '../interfaces/health-check.interface.js';
import { HealthMetrics } from '../interfaces/health-metrics.type.js';
import { HealthRow } from '../interfaces/health-row.interface.js';
import { HealthSources } from '../interfaces/health-sources.interface.js';
import { alertChecks } from './alert-checks.js';
import {
  aiCheck,
  backupsCheck,
  bookingCheck,
  databaseCheck,
  emailCheck,
  jobsCheck,
  serverCheck,
  siteCheck,
  smsCheck,
} from './positive-checks.js';
import { worstStatus } from './worst-status.js';

/** Every row is the worst of its alerts and its positive check. */
export function buildRows(
  rules: GrafanaRule[] | null,
  metrics: HealthMetrics,
  sources: HealthSources,
  now: Date,
): HealthRow[] {
  const alerts = alertChecks(rules, now);
  const merge = (key: HealthRowKey, check: HealthCheck): HealthRow => {
    const alert = alerts.get(key)!;
    return {
      key,
      status: worstStatus(alert.status, check.status),
      confirmedAt: check.confirmedAt,
      facts: check.facts,
      problems: [...alert.problems, ...check.problems],
    };
  };
  const site = merge(HealthRowKey.SITE, siteCheck(metrics, now));
  return [
    site,
    merge(
      HealthRowKey.BOOKING,
      bookingCheck(metrics, sources.lastBookingAt, site, now),
    ),
    merge(HealthRowKey.JOBS, jobsCheck(metrics, now)),
    merge(HealthRowKey.DATABASE, databaseCheck(sources, metrics, now)),
    merge(HealthRowKey.EMAIL, emailCheck(sources)),
    merge(HealthRowKey.SMS, smsCheck(sources, now)),
    merge(HealthRowKey.AI, aiCheck(sources, now)),
    merge(HealthRowKey.BACKUPS, backupsCheck(metrics, now)),
    merge(HealthRowKey.SERVER, serverCheck(metrics, now)),
  ];
}
