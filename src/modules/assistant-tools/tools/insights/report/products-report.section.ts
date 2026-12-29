import { quantityText } from '../../../../../shared/quantity/quantity-text.js';
import { Injectable } from '@nestjs/common';
import { ProductsReportFactory } from '../../../../products/analytics/factories/products-report.factory.js';
import { ProductsReportService } from '../../../../products/analytics/services/products-report.service.js';
import { TOOL_PAGE_SIZE } from '../../../constants/tool-limits.js';
import { idTail } from '../../../format/id-tail.js';
import { moneyText } from '../../../format/money-text.js';
import { CabinetLinks } from '../../../services/cabinet-links.service.js';
import { ReportSection } from '../enums/report-section.enum.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';
import { ReportSectionReader } from '../interfaces/report-section-reader.interface.js';
import { dashboardRange, rangeLines } from '../report-range.js';

/** Products of «Услуги и товары»: what sold, the profit and the stock now. No comparison, as on the screen. */
@Injectable()
export class ProductsReportSection implements ReportSectionReader {
  readonly section = ReportSection.PRODUCTS;

  constructor(
    private readonly report: ProductsReportService,
    private readonly factory: ProductsReportFactory,
    private readonly links: CabinetLinks,
  ) {}

  async read(request: ReportRequest): Promise<string[]> {
    const { location } = request;
    const data = await this.report.read(
      location.id,
      dashboardRange(request.period),
    );
    const { rows, totals, currency } = this.factory.build(data);
    const money = (value: number) => moneyText(value.toFixed(2), currency);
    return [
      ...rangeLines(data.range, request, false),
      `Продано товаров: ${quantityText(totals.qty)} на ${money(totals.revenue)}. За вычетом возвратов.`,
      totals.profit !== null &&
        `Прибыль: ${money(totals.profit)}. Выручка минус себестоимость, только товары с ценой закупки.`,
      rows.length === 0 && 'Продаж товаров в этом периоде нет.',
      ...rows.slice(0, TOOL_PAGE_SIZE).map((row) => {
        const facts = [
          `продано ${quantityText(row.qty)} на ${money(row.revenue)}`,
          row.profit === null
            ? 'прибыль не посчитать: нет цены закупки'
            : `прибыль ${money(row.profit)}`,
          row.stock !== null && `остаток ${quantityText(row.stock)}`,
          row.lowStock && 'заканчивается',
        ].filter(Boolean);
        return `${row.name}: ${facts.join(', ')} ${idTail({ product_id: row.productId })}`;
      }),
      rows.length > TOOL_PAGE_SIZE &&
        `Показаны ${TOOL_PAGE_SIZE} товаров с наибольшей выручкой из ${rows.length}.`,
      this.links.check(this.links.analytics(location.id, 'catalog')),
    ].filter((line): line is string => !!line);
  }
}
