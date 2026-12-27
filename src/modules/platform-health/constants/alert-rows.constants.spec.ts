import { readFileSync } from 'node:fs';
import { ALERT_RULES } from './alert-rows.constants.js';

const RULES = 'docker/grafana/provisioning/alerting/rules.yaml';
const UID = '- uid: ';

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
