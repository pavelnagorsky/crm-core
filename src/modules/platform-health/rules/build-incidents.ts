import { ALERT_RULES } from '../constants/alert-rows.constants.js';
import { INCIDENT_GAP_MS } from '../constants/health.constants.js';
import { GrafanaAnnotation } from '../interfaces/grafana-annotation.interface.js';
import { GrafanaRule } from '../interfaces/grafana-rule.interface.js';
import { HealthIncident } from '../interfaces/health-incident.interface.js';
import { IncidentSpan as Span } from '../interfaces/incident-span.interface.js';
import { firingAlerts } from './alert-checks.js';

/**
 * Changes of alert states into incidents, newest first. Only «Alerting» opens one and «Normal» closes it: a rule that
 * was only pending, or flapped through an error, is not a problem. Spans of one rule that touch are one incident.
 */
export function buildIncidents(
  annotations: GrafanaAnnotation[],
  rules: GrafanaRule[],
  from: Date,
): HealthIncident[] {
  const uidByTitle = new Map(rules.map((rule) => [rule.name, rule.uid]));
  const spans = new Map<string, Span[]>();
  const open = new Map<string, { uid: string; from: number }>();
  const add = (uid: string, span: Span) =>
    spans.set(uid, [...(spans.get(uid) ?? []), span]);

  for (const change of [...annotations].sort((a, b) => a.time - b.time)) {
    const uid = uidByTitle.get(change.alertName);
    if (!uid || !ALERT_RULES[uid]) continue;
    // One instance of a rule: its labels are in the tags.
    const instance = [uid, ...[...(change.tags ?? [])].sort()].join('|');
    const started = open.get(instance);
    if (change.newState.startsWith('Alerting')) {
      if (!started) open.set(instance, { uid, from: change.time });
    } else if (change.newState.startsWith('Normal')) {
      if (started) add(uid, { from: started.from, to: change.time });
      // It was firing already when the period began.
      else if (change.prevState.startsWith('Alerting'))
        add(uid, { from: from.getTime(), to: change.time });
      open.delete(instance);
    }
  }

  const byUid = new Map(rules.map((rule) => [rule.uid, rule]));
  for (const { uid, from: startedAt } of open.values()) {
    const rule = byUid.get(uid)!;
    // Grafana may lose the closing change (a restart): a quiet rule ends at its last run.
    const to =
      rule.state === 'firing'
        ? null
        : Math.max(startedAt, new Date(rule.lastEvaluation).getTime());
    add(uid, { from: startedAt, to });
  }
  // Firing since before the period: no change inside it.
  for (const rule of rules) {
    if (rule.state !== 'firing' || !ALERT_RULES[rule.uid]) continue;
    for (const alert of firingAlerts(rule)) {
      const activeAt = new Date(alert.activeAt ?? '').getTime();
      if (activeAt > 0) add(rule.uid, { from: activeAt, to: null });
    }
  }

  return [...spans]
    .flatMap(([uid, list]) => {
      const { code, rows, control } = ALERT_RULES[uid];
      return merged(list).map((span) => ({
        key: control ? null : rows[0],
        code,
        from: new Date(span.from),
        to: span.to === null ? null : new Date(span.to),
      }));
    })
    .sort((a, b) => b.from.getTime() - a.from.getTime());
}

function merged(spans: Span[]): Span[] {
  const result: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    const last = result.at(-1);
    if (last && (last.to === null || span.from - last.to <= INCIDENT_GAP_MS)) {
      last.to =
        last.to === null || span.to === null
          ? null
          : Math.max(last.to, span.to);
    } else result.push({ ...span });
  }
  return result;
}
