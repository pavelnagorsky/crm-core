export enum DashboardWidgetKey {
  /**
   * Big number: money from confirmed and completed bookings plus posted product orders.
   * Voided orders and other booking statuses are not included. Currency is `meta.currency`.
   * `metric.spark` is a thin line of that money per day or week. More is better.
   */
  REVENUE_TOTAL = 'REVENUE_TOTAL',

  /**
   * Big number: actual money from completed bookings and posted product orders.
   * Confirmed visits that have not happened yet are left out. Currency is `meta.currency`.
   * `metric.spark` is a thin line of that money per day or week. More is better.
   */
  REVENUE_COMPLETED = 'REVENUE_COMPLETED',

  /**
   * Pie chart of revenue by kind: net services and products plus certificates and abonements sold.
   * Certificate and abonement payments reduce service/product rows; item values add up to total revenue.
   * `breakdown.items` contains each type's amount and `sharePct`; total is their sum.
   * Currency is `meta.currency`. No topN limit or previous-period comparison.
   */
  REVENUE_BY_SALE_TYPE = 'REVENUE_BY_SALE_TYPE',

  /**
   * A line chart of money from confirmed/completed bookings and posted product orders.
   * Each point's value is `revenue`. `comparisonPoints` is the previous period, aligned by
   * index, not by date. There is no separate big number. Currency is `meta.currency`.
   */
  REVENUE_SERIES = 'REVENUE_SERIES',

  /**
   * Big number: total revenue per completed visit. Standalone product sales contribute to revenue
   * but do not increase the visit count. Currency is `meta.currency`.
   */
  AVG_TICKET = 'AVG_TICKET',

  /**
   * Big number: every booking in the period, whatever its status.
   * `metric.spark` is a thin line of that count per day or week. More is better.
   */
  BOOKINGS_TOTAL = 'BOOKINGS_TOTAL',

  /**
   * Big number: bookings that were actually finished.
   * `metric.spark` is a thin line of that count per day or week. More is better.
   */
  BOOKINGS_COMPLETED = 'BOOKINGS_COMPLETED',

  /**
   * Big number: bookings that were cancelled.
   * `metric.spark` is a thin line of that count per day or week. Growth here is a bad sign.
   */
  BOOKINGS_CANCELLED = 'BOOKINGS_CANCELLED',

  /**
   * Big number: bookings where the client did not show up.
   * `metric.spark` is a thin line of that count per day or week. Growth here is a bad sign.
   */
  BOOKINGS_NO_SHOW = 'BOOKINGS_NO_SHOW',

  /**
   * Big number: bookings still waiting to be confirmed.
   * `metric.spark` is a thin line of that count per day or week. Growth here is a bad sign.
   */
  BOOKINGS_PENDING = 'BOOKINGS_PENDING',

  /**
   * Stacked bars of bookings over the period, one stack per day or week.
   * Each point's keys are lowercase statuses that actually occurred, such as
   * `confirmed`, `completed`, `cancelled`, `no_show`, `pending`.
   * `comparisonPoints` is the previous period, aligned by index. There is no big number.
   */
  BOOKINGS_SERIES = 'BOOKINGS_SERIES',

  /**
   * Bars of the channels bookings were made through, tallest first: Online (booking page),
   * Widget, Manual. Item ids are BookingChannel values. Bar height is the count. `sharePct` is
   * that bar's share of `breakdown.total`. There is no comparison with the previous period.
   */
  BOOKINGS_BY_CHANNEL = 'BOOKINGS_BY_CHANNEL',

  /**
   * Bars of where bookings came from by marketing source, tallest first (dimension
   * "trafficSource"). Bookings are counted by when they were made (createdAt in the period).
   * Item ids are TrafficSource values or "NONE" (manual bookings without a source); labels are
   * Russian. `value` is bookings, `secondaryValue` new clients (first bookings of a client in the
   * brand), `sharePct` the share of `breakdown.total`. No comparison with the previous period.
   */
  BOOKINGS_BY_TRAFFIC_SOURCE = 'BOOKINGS_BY_TRAFFIC_SOURCE',

  /**
   * Big number: cancelled bookings as a percent of cancelled + confirmed + completed.
   * Pending and no-shows are left out so they do not water the rate down.
   * There is no sparkline. Growth here is a bad sign.
   */
  CANCELLATION_RATE = 'CANCELLATION_RATE',

  /**
   * Big number: no-shows as a percent of no-shows + completed visits.
   * There is no sparkline. Growth here is a bad sign.
   */
  NO_SHOW_RATE = 'NO_SHOW_RATE',

  /**
   * A 7x24 grid of booking counts. `xLabels` are hours as strings "0".."23" in business
   * timezone. `yLabels` are ISO weekday numbers "1".."7" (1=Monday..7=Sunday). The frontend
   * maps both axes to localized labels. `matrix[y][x]` is the count of bookings that started
   * in that weekday-hour cell over the selected period. All statuses are counted.
   */
  BOOKINGS_HEATMAP = 'BOOKINGS_HEATMAP',

  /**
   * Bars of revenue per staff member, tallest first. `value` includes attributed revenue from
   * confirmed/completed services and posted product sales. `secondaryValue` is completed
   * service lines plus product orders.
   * `sharePct` is the staff member's share of `breakdown.total`. Limited to `topN` (default 5).
   * No comparison with the previous period.
   */
  REVENUE_BY_STAFF = 'REVENUE_BY_STAFF',

  /**
   * Big number: completed bookings as a percent of all bookings in the period.
   * Denominator is all statuses combined. More is better.
   * There is no sparkline.
   */
  COMPLETION_RATE = 'COMPLETION_RATE',
}
