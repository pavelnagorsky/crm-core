import {
  ALERT_RULES,
  TARGET_DOWN_RULE,
  TARGET_ROWS,
} from '../constants/alert-rows.constants.js';
import { RULE_STALE_GRACE_MS } from '../constants/health.constants.js';
import { HealthRowKey } from '../enums/health-row-key.enum.js';
import { HealthStatus } from '../enums/health-status.enum.js';
import { AlertRuleTarget } from '../interfaces/alert-rule-target.interface.js';
import { GrafanaAlert } from '../interfaces/grafana-alert.interface.js';
import { GrafanaRule } from '../interfaces/grafana-rule.interface.js';
import { HealthCheck } from '../interfaces/health-check.interface.js';
import { HealthFacts } from '../interfaces/health-facts.type.js';
import { HealthProblem } from '../interfaces/health-problem.interface.js';
import { worstStatus } from './worst-status.js';

/** Labels of an alert that name what is wrong. */
const SUBJECT_LABELS = [
  'container',
  'name',
  'cron',
  'queue',
  'type',
  'device',
  'job',
];

/** What the alerts of Grafana say about every row. `rules` is null when Grafana did not answer. */
export function alertChecks(
  rules: GrafanaRule[] | null,
  now: Date,
): Map<HealthRowKey, HealthCheck> {
  const checks = new Map<HealthRowKey, HealthCheck>(
    Object.values(HealthRowKey).map((key) => [
      key,
      { status: HealthStatus.OK, confirmedAt: null, facts: {}, problems: [] },
    ]),
  );
  const add = (
    rows: readonly HealthRowKey[],
    status: HealthStatus,
    problem?: HealthProblem,
  ) => {
    for (const key of rows) {
      const check = checks.get(key)!;
      check.status = worstStatus(check.status, status);
      if (problem) check.problems.push(problem);
    }
  };
  const byUid = new Map(rules?.map((rule) => [rule.uid, rule]));

  for (const [uid, target] of Object.entries(ALERT_RULES)) {
    const rule = byUid.get(uid);
    if (!rule || isStale(rule, now)) {
      add(target.rows, HealthStatus.NO_DATA);
    } else if (rule.state === 'firing') {
      const alerts = firingAlerts(rule);
      add(
        rowsOf(uid, target, alerts),
        target.control ? HealthStatus.NO_DATA : severity(rule),
        {
          code: target.code,
          since: earliest(alerts),
          params: paramsOf(alerts),
        },
      );
    } else if (cannotTell(rule)) {
      add(target.rows, HealthStatus.NO_DATA);
    }
  }
  return checks;
}

export function firingAlerts(rule: GrafanaRule): GrafanaAlert[] {
  return (rule.alerts ?? []).filter((alert) =>
    alert.state.startsWith('Alerting'),
  );
}

function isStale(rule: GrafanaRule, now: Date): boolean {
  const age = now.getTime() - new Date(rule.lastEvaluation).getTime();
  return (
    !!rule.isPaused ||
    !(age <= rule.intervalSeconds * 2000 + RULE_STALE_GRACE_MS)
  );
}

/** With `execErrState: OK` a failed query looks inactive and healthy; only the instance tells. */
function cannotTell(rule: GrafanaRule): boolean {
  return (
    rule.health === 'error' ||
    (rule.alerts ?? []).some((alert) => alert.state === 'Normal (Error)')
  );
}

function rowsOf(
  uid: string,
  target: AlertRuleTarget,
  alerts: GrafanaAlert[],
): readonly HealthRowKey[] {
  if (uid !== TARGET_DOWN_RULE) return target.rows;
  return [
    ...new Set(
      alerts.flatMap((alert) => TARGET_ROWS[alert.labels?.job ?? ''] ?? []),
    ),
  ];
}

function severity(rule: GrafanaRule): HealthStatus {
  return rule.labels?.severity === 'critical'
    ? HealthStatus.DOWN
    : HealthStatus.WARNING;
}

function earliest(alerts: GrafanaAlert[]): Date | null {
  const times = alerts
    .map((alert) => new Date(alert.activeAt ?? '').getTime())
    .filter((time) => time > 0);
  return times.length ? new Date(Math.min(...times)) : null;
}

function paramsOf(alerts: GrafanaAlert[]): HealthFacts {
  const params: HealthFacts = { count: Math.max(alerts.length, 1) };
  for (const label of SUBJECT_LABELS) {
    const values = alerts
      .map((alert) => alert.labels?.[label])
      .filter((value): value is string => !!value);
    if (values.length) params[label] = [...new Set(values)].join(', ');
  }
  return params;
}
