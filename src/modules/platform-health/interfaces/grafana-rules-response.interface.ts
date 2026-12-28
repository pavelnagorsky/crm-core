import { GrafanaRule } from './grafana-rule.interface.js';

export interface GrafanaRulesResponse {
  data: {
    groups: {
      interval: number;
      rules: Omit<GrafanaRule, 'intervalSeconds'>[];
    }[];
  };
}
