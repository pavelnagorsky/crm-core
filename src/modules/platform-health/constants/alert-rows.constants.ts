import { HealthProblemCode as Code } from '../enums/health-problem-code.enum.js';
import { HealthRowKey as Row } from '../enums/health-row-key.enum.js';
import { AlertRuleTarget } from '../interfaces/alert-rule-target.interface.js';

const row = (code: Code, key: Row): AlertRuleTarget => ({ code, rows: [key] });
const control = (code: Code, ...rows: Row[]): AlertRuleTarget => ({
  code,
  rows,
  control: true,
});

/** Every rule of docker/grafana/provisioning/alerting/rules.yaml by its uid; the spec fails for a missing one. */
export const ALERT_RULES: Readonly<Record<string, AlertRuleTarget>> = {
  'klendo-api-down': row(Code.API_DOWN, Row.SITE),
  'klendo-api-replica-down': row(Code.API_REPLICA_DOWN, Row.SITE),
  'klendo-http-5xx': row(Code.HTTP_5XX, Row.SITE),
  'klendo-booking-slow': row(Code.BOOKING_SLOW, Row.BOOKING),
  'klendo-event-loop': row(Code.EVENT_LOOP, Row.SITE),
  'klendo-db-pool': row(Code.DB_POOL, Row.DATABASE),
  'klendo-worker-down': row(Code.WORKER_DOWN, Row.JOBS),
  'klendo-emails-failing': row(Code.EMAILS_FAILING, Row.EMAIL),
  'klendo-domain-events-lost': row(Code.DOMAIN_EVENTS_LOST, Row.JOBS),
  'klendo-staff-notification-lost': row(Code.STAFF_NOTIFICATION_LOST, Row.JOBS),
  'klendo-cron-stale': row(Code.CRON_STALE, Row.JOBS),
  'klendo-redis-down': row(Code.REDIS_DOWN, Row.DATABASE),
  'klendo-pg-connections': row(Code.PG_CONNECTIONS, Row.DATABASE),
  'klendo-server-memory': row(Code.SERVER_MEMORY, Row.SERVER),
  'klendo-oom-kill': row(Code.OOM_KILL, Row.SERVER),
  'klendo-disk-low': row(Code.DISK_LOW, Row.SERVER),
  'klendo-disk-critical': row(Code.DISK_CRITICAL, Row.SERVER),
  'klendo-nginx-host-5xx': row(Code.NGINX_5XX, Row.SITE),
  'klendo-nginx-host-400-413': row(Code.NGINX_400_413, Row.SITE),
  'klendo-backup-missing': row(Code.BACKUP_MISSING, Row.BACKUPS),
  'klendo-backup-error': row(Code.BACKUP_ERROR, Row.BACKUPS),
  // The rows of a target that is down come from TARGET_ROWS; these are all of them.
  'klendo-target-down': control(
    Code.TARGET_DOWN,
    Row.DATABASE,
    Row.SERVER,
    Row.BACKUPS,
    Row.SITE,
  ),
  'klendo-watchdog-prometheus': control(
    Code.WATCHDOG_PROMETHEUS,
    Row.SITE,
    Row.BOOKING,
    Row.JOBS,
    Row.DATABASE,
    Row.SERVER,
  ),
  'klendo-watchdog-loki': control(Code.WATCHDOG_LOKI, Row.SITE, Row.BACKUPS),
  'klendo-logs-missing': control(Code.LOGS_MISSING, Row.SITE, Row.BACKUPS),
};

export const TARGET_DOWN_RULE = 'klendo-target-down';

/** Which rows lose their data when Prometheus cannot scrape a job. */
export const TARGET_ROWS: Readonly<Record<string, readonly Row[]>> = {
  node: [Row.SERVER],
  cadvisor: [Row.SERVER],
  postgres: [Row.DATABASE],
  redis: [Row.DATABASE],
  loki: [Row.BACKUPS],
  alloy: [Row.SITE, Row.BACKUPS],
};
