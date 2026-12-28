import { Money } from '../../billing/interfaces/money.interface.js';

export interface AnalyticsPlan {
  /** The id of the plan or `AI`. */
  key: string;
  /** Null for the AI. */
  name: string | null;
  paying: number;
  yearly: number;
  monthlyIncome: Money[];
}
