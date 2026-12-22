/**
 * A group of the totals query of a history list as the database returns it: the rows of one
 * currency that count toward the totals (`counted`) or only toward the number of rows.
 */
export interface ClientHistorySqlTotal {
  currency: string;
  counted: boolean;
  count: number;
  amount: string;
}
