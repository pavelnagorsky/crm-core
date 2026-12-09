import { Injectable } from '@nestjs/common';
import { DashboardRangeDto } from '../../../dashboard/dto/dashboard-range.dto.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import { DashboardRangeService } from '../../../dashboard/services/dashboard-range.service.js';
import { ProductSalesProductRow } from '../../../orders/aggregates/interfaces/product-sales-product-row.interface.js';
import { ProductStockRow } from '../../../orders/aggregates/interfaces/product-stock-row.interface.js';
import { OrdersAggregatesService } from '../../../orders/aggregates/services/orders-aggregates.service.js';

export interface ProductsReportData {
  range: ResolvedRange;
  sales: ProductSalesProductRow[];
  stock: ProductStockRow[];
}

@Injectable()
export class ProductsReportService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly orders: OrdersAggregatesService,
  ) {}

  async read(locationId: string, dto: DashboardRangeDto): Promise<ProductsReportData> {
    const range = await this.ranges.resolve(locationId, dto);
    const sales = await this.orders.productSalesByProduct({
      locationIds: [locationId],
      from: range.from,
      to: range.to,
    });
    const stock = await this.orders.productStock(
      locationId,
      sales.map((row) => row.productId),
    );
    return { range, sales, stock };
  }
}
