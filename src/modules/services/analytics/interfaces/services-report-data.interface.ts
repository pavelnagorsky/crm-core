import { ServiceSalesRow } from '../../../bookings/interfaces/service-sales-row.interface.js';
import { IdleService } from '../../../bookings/interfaces/idle-service.interface.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import { ProductSalesProductRow } from '../../../orders/aggregates/interfaces/product-sales-product-row.interface.js';

/** What the services report reads for one period. */
export interface ServicesPeriodData {
  services: ServiceSalesRow[];
  products: ProductSalesProductRow[];
}

export interface ServicesReportData {
  range: ResolvedRange;
  current: ServicesPeriodData;
  previous?: ServicesPeriodData;
  idle: IdleService[];
}
