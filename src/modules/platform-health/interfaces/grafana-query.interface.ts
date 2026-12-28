import { GrafanaDatasource } from '../enums/grafana-datasource.enum.js';
import { HealthMetric } from '../enums/health-metric.enum.js';

export interface GrafanaQuery {
  metric: HealthMetric;
  datasource: GrafanaDatasource;
  expr: string;
}
