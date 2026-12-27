import { GrafanaDatasource } from '../enums/grafana-datasource.enum.js';
import { HealthMetric } from '../enums/health-metric.enum.js';
import { GrafanaQuery } from '../interfaces/grafana-query.interface.js';

const BOOKING_ROUTES =
  '/locations/:locationId/calendar/public/available-(slots|days)|/public/locations/:locationId/group-sessions(/days)?';
const FILESYSTEMS = 'fstype=~"ext[234]|xfs|btrfs|zfs|vfat"';

const prometheus = (metric: HealthMetric, expr: string): GrafanaQuery => ({
  metric,
  expr,
  datasource: GrafanaDatasource.PROMETHEUS,
});

export const PROMETHEUS_QUERIES: readonly GrafanaQuery[] = [
  prometheus(
    HealthMetric.SCRAPED_AT,
    'max(timestamp(up{job="app", service="api"} == 1))',
  ),
  prometheus(
    HealthMetric.RESPONSE_SECONDS,
    'histogram_quantile(0.5, sum by (le) (rate(http_server_request_duration_seconds_bucket{job="app", service="api"}[5m])))',
  ),
  // Refused ones (4xx) are left out: a robot with a dead link is not a failure of the booking.
  prometheus(
    HealthMetric.BOOKING_REQUESTS,
    `sum(increase(http_server_request_duration_seconds_count{job="app", status_class!="4xx", route=~"${BOOKING_ROUTES}"}[24h]))`,
  ),
  prometheus(
    HealthMetric.BOOKING_SUCCESSES,
    `sum(increase(http_server_request_duration_seconds_count{job="app", status_class="2xx", route=~"${BOOKING_ROUTES}"}[24h]))`,
  ),
  prometheus(
    HealthMetric.CRON_SUCCESS_AT,
    'max(klendo_cron_last_success_timestamp_seconds{job="app"})',
  ),
  prometheus(
    HealthMetric.JOBS_WAITING,
    'sum(klendo_job_queue_jobs{job="app", state="ready", queue!~".+[.]dead-letter"})',
  ),
  prometheus(
    HealthMetric.JOBS_STUCK,
    'sum(klendo_domain_events_dead_letter{job="app"})',
  ),
  prometheus(
    HealthMetric.DB_CONNECTIONS,
    'sum(pg_stat_activity_count{datname!~"template.*|postgres"})',
  ),
  prometheus(
    HealthMetric.DB_CONNECTIONS_MAX,
    'max(pg_settings_max_connections)',
  ),
  prometheus(HealthMetric.NODE_UP, 'max(up{job="node"})'),
  prometheus(
    HealthMetric.MEMORY_PERCENT,
    '100 * (1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes))',
  ),
  prometheus(
    HealthMetric.DISK_PERCENT,
    `100 * (1 - min(node_filesystem_avail_bytes{${FILESYSTEMS}} / node_filesystem_size_bytes{${FILESYSTEMS}}))`,
  ),
];

/** The time of the last successful backup, seconds. */
export const LOKI_QUERIES: readonly GrafanaQuery[] = [
  {
    metric: HealthMetric.BACKUP_AT,
    datasource: GrafanaDatasource.LOKI,
    expr: 'max(max_over_time({service="backup"} |= "[Backup] completed" | label_format ts="{{ __timestamp__ | unixEpoch }}" | unwrap ts [26h]))',
  },
];
