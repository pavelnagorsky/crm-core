import { AnalyticsLoss } from '../enums/analytics-loss.enum.js';

export interface AnalyticsLossFact {
  brandId: string;
  loss: AnalyticsLoss;
  lostAt: Date;
}
