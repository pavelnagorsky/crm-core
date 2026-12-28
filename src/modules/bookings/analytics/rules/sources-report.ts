import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';
import { TrafficSourceViews } from '../../../booking-traffic/interfaces/traffic-source-views.interface.js';
import { sharePct } from '../../../dashboard/rules/analytics-kpi.js';
import { TrafficSourceTotals } from '../../interfaces/traffic-source-totals.interface.js';
import { SourcesFunnelStep } from '../enums/sources-funnel-step.enum.js';

export interface SourceReportRow {
  /** Null: bookings without a source. */
  source: TrafficSource | null;
  views: number | null;
  bookings: number;
  /** Null without views, or with fewer views than bookings made through a page or widget. */
  conversionPct: number | null;
  came: number;
  revenue: number;
  newClients: number;
}

export interface FunnelStepValue {
  step: SourcesFunnelStep;
  /** Null for a step the page does not report yet. */
  count: number | null;
}

/**
 * Conversion is the share of views that turned into a booking through a page or widget. A booking made through a
 * direct link has no view, so with fewer views than bookings the share would pass 100%: it is left out.
 */
export function conversionPct(
  views: number | null,
  channelBookings: number,
): number | null {
  if (views === null || views <= 0 || channelBookings > views) return null;
  return sharePct(channelBookings, views);
}

/** One row per source with bookings or views, most revenue first. */
export function sourceReportRows(
  totals: TrafficSourceTotals,
  views: readonly TrafficSourceViews[],
): SourceReportRow[] {
  const seen = new Map(views.map((row) => [row.source, row.views]));
  const booked = new Map(totals.sources.map((row) => [row.source, row]));
  const sources = new Set<TrafficSource | null>([
    ...booked.keys(),
    ...views.filter((row) => row.views > 0).map((row) => row.source),
  ]);
  return [...sources]
    .map((source) => {
      const row = booked.get(source);
      const count = source === null ? null : (seen.get(source) ?? 0);
      return {
        source,
        views: count,
        bookings: row?.bookings ?? 0,
        conversionPct: conversionPct(count, row?.channelBookings ?? 0),
        came: row?.completedVisits ?? 0,
        revenue: +(row?.completedRevenue.toNumber() ?? 0).toFixed(2),
        newClients: row?.newClients ?? 0,
      };
    })
    .sort(
      (left, right) =>
        right.revenue - left.revenue ||
        right.bookings - left.bookings ||
        (left.source ?? '').localeCompare(right.source ?? ''),
    );
}

/**
 * The select steps of a period that ends after the pages started counting them (`since`, the
 * first counted hour); null otherwise.
 */
export function periodSelects(
  views: readonly TrafficSourceViews[],
  end: Date,
  since: Date | null,
): { service: number; slot: number } | null {
  if (!since || end <= since) return null;
  return {
    service: views.reduce((sum, row) => sum + row.serviceSelects, 0),
    slot: views.reduce((sum, row) => sum + row.slotSelects, 0),
  };
}

/**
 * The way to a visit: views, a service picked, a time picked, bookings through a page or widget, completed ones.
 * `selects` is null for a period before the pages counted the select steps.
 */
export function funnelSteps(
  views: number,
  selects: { service: number; slot: number } | null,
  viaPages: { bookings: number; came: number },
): FunnelStepValue[] {
  return [
    { step: SourcesFunnelStep.PAGE_VIEW, count: views },
    { step: SourcesFunnelStep.SERVICE_SELECT, count: selects?.service ?? null },
    { step: SourcesFunnelStep.SLOT_SELECT, count: selects?.slot ?? null },
    { step: SourcesFunnelStep.BOOKED, count: viaPages.bookings },
    { step: SourcesFunnelStep.CAME, count: viaPages.came },
  ];
}

/** Bookings that came without a mark: a direct visit or no source at all. */
export function untaggedBookings(totals: TrafficSourceTotals): number {
  return totals.sources
    .filter((row) => row.source === null || row.source === TrafficSource.DIRECT)
    .reduce((sum, row) => sum + row.bookings, 0);
}
