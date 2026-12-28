import { HealthMetric } from '../enums/health-metric.enum.js';

/** A value or null (no data). A missing key: the query failed. */
export type HealthMetrics = Partial<Record<HealthMetric, number | null>>;
