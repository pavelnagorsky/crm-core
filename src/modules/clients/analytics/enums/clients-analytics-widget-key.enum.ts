export enum ClientsAnalyticsWidgetKey {
  /**
   * Big number: how many people completed their first visit in the selected period.
   * Someone added to the database who has not shown up yet is not included.
   * `metric.spark` is a thin line of those first visits per day or week.
   * A rising line means acquisition got stronger. `higherIsBetter` is true.
   */
  NEW_CLIENTS = 'NEW_CLIENTS',

  /**
   * Big number: the percent of completed visits made by people who had already
   * visited before. 70 means seven of ten visits were not a first visit.
   * `series.points` are stacked bars, each split into `new` and `returning`.
   * `comparisonPoints` is the same split for the previous period, aligned by index.
   * A new client's second visit in the same period already counts as `returning`.
   */
  REPEAT_VISIT_SHARE = 'REPEAT_VISIT_SHARE',

  /**
   * Big number: sleeping clients today, the SLEEPING tab of the client list: no future booking,
   * two of their own intervals since the last visit (with one or two visits 60 days at least), less
   * than 180 days. The tile and the tab show one number. Counted on the client read model now,
   * whatever the period; no previous value. Growth here is a bad sign (`higherIsBetter` false).
   * `breakdown.items` are three bars, always in this order: 30-60, 60-90, 90+ days since the
   * last visit at the end of the period. Bar height is how many people. `secondaryValue` is
   * what their visit cost on average. The bars do not add up to `metric.value`.
   */
  DORMANT_CLIENTS = 'DORMANT_CLIENTS',

  /**
   * Big number: average money one person brought in the period, adding up all their
   * completed visits. This is not the average ticket: three visits by one person count
   * as one client. Currency is `meta.currency`.
   * `metric.spark` is a thin line of the same ratio per day or week. The points do not
   * add up to the big number, because a person who came in two different weeks is in both.
   */
  REVENUE_PER_CLIENT = 'REVENUE_PER_CLIENT',

  /**
   * Bars of new clients by where they came from, tallest first (kind `breakdown`, dimension
   * "acquisitionSource"). A new client is one whose first booking in the brand was made in the
   * period (acquiredAt); imported clients are never new. The source is the client's acquisition
   * source as staff may have corrected it. Item ids are TrafficSource values or "NONE"; labels
   * are Russian. `value` is clients, `sharePct` the share of `breakdown.total`. Brand-wide, no
   * previous period.
   */
  NEW_CLIENTS_BY_SOURCE = 'NEW_CLIENTS_BY_SOURCE',
}
