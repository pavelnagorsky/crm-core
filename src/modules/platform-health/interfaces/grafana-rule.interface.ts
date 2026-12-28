import { GrafanaAlert } from './grafana-alert.interface.js';

export interface GrafanaRule {
  uid: string;
  /** The title of the rule. */
  name: string;
  state: string;
  health: string;
  /** `0001-01-01T00:00:00Z` before the first run. */
  lastEvaluation: string;
  isPaused?: boolean;
  labels?: Record<string, string>;
  alerts?: GrafanaAlert[];
  /** Of the group of the rule. */
  intervalSeconds: number;
}
