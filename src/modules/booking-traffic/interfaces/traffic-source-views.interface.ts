import { TrafficSource } from '../enums/traffic-source.enum.js';

/** Views, form opens and funnel steps of a location's booking pages and widgets from one source over a period. */
export interface TrafficSourceViews {
  source: TrafficSource;
  views: number;
  formOpens: number;
  serviceSelects: number;
  slotSelects: number;
}
