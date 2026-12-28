import { BusinessIncome } from './business-income.interface.js';

export interface PlanIncome extends BusinessIncome {
  planId: string;
  planName: string;
}
