import { WidgetPeriodDto } from '../../dashboard/dto/widget-period.dto.js';
import { ResourceInsight } from './resource-insight.interface.js';

/** The resources of a period with what their export needs: the period as instants and the locale. */
export interface ResourceInsightsReport {
  items: ResourceInsight[];
  period: WidgetPeriodDto;
  timezone: string;
  currency: string;
}
