import { readFileSync } from 'node:fs';
import { ALERT_RULES, TARGET_ROWS } from './alert-rows.constants.js';

const RULES = 'docker/grafana/provisioning/alerting/rules.yaml';
const UID = '- uid: ';
const PROMETHEUS = 'docker/prometheus/prometheus.yml';
const JOB = '- job_name: ';

describe('alert rules of Grafana', () => {
  const uids = readFileSync(RULES, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith(UID))
    .map((line) => line.slice(UID.length));

  it('each has a row, and no row maps a rule that is gone', () => {
    expect(uids.length).toBeGreaterThan(0);
    expect(Object.keys(ALERT_RULES).sort()).toEqual([...uids].sort());
  });
});

describe('scrape jobs of Prometheus', () => {
  const jobs = readFileSync(PROMETHEUS, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith(JOB))
    .map((line) => line.slice(JOB.length));

  // The job `app` is left out of klendo-target-down: the api and the worker have their own alerts.
  it('each has its rows for a lost target', () => {
    expect(jobs).toContain('app');
    expect(Object.keys(TARGET_ROWS).sort()).toEqual(
      jobs.filter((job) => job !== 'app').sort(),
    );
  });
});
