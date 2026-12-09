import { Injectable } from '@nestjs/common';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { AnalyticsProductsDto } from '../dto/analytics-products.dto.js';
import { productReportRows } from '../rules/product-report.js';
import { ProductsReportData } from '../services/products-report.service.js';

const PRODUCT_ROW_LIMIT = 200;

@Injectable()
export class ProductsReportFactory {
  constructor(private readonly buckets: DashboardBucketFactory) {}

  build(data: ProductsReportData): AnalyticsProductsDto {
    const all = productReportRows(data.sales, data.stock);
    const profits = all.flatMap((row) => (row.profit === null ? [] : [row.profit]));
    return {
      period: this.buckets.periodDto(data.range),
      currency: data.range.currency,
      rows: all.slice(0, PRODUCT_ROW_LIMIT),
      totals: {
        qty: +all.reduce((sum, row) => sum + row.qty, 0).toFixed(3),
        revenue: +all.reduce((sum, row) => sum + row.revenue, 0).toFixed(2),
        profit:
          profits.length > 0 ? +profits.reduce((sum, value) => sum + value, 0).toFixed(2) : null,
      },
    };
  }
}
