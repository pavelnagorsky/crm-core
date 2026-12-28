/** Whose money and of what time: the same for the totals by month and for the payments behind them. */
export interface ReceivedScope {
  /** By `paidAt`; `to` is exclusive. */
  from: Date;
  to: Date;
  /** Payments recorded later are left out: a total counted at this moment keeps matching its list. */
  knownAt: Date;
  /** Of the calendar months. */
  timezone: string;
  exceptBrandIds: string[];
}
