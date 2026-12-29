import { quantityText } from '../../../../../shared/quantity/quantity-text.js';
import { Injectable } from '@nestjs/common';
import { AnalyticsServiceRowDto } from '../../../../services/analytics/dto/analytics-service-row.dto.js';
import { ServicesReportFactory } from '../../../../services/analytics/factories/services-report.factory.js';
import { ServicesReportService } from '../../../../services/analytics/services/services-report.service.js';
import { TOOL_PAGE_SIZE } from '../../../constants/tool-limits.js';
import { idTail } from '../../../format/id-tail.js';
import { moneyText } from '../../../format/money-text.js';
import { CabinetLinks } from '../../../services/cabinet-links.service.js';
import { ReportSection } from '../enums/report-section.enum.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';
import { ReportSectionReader } from '../interfaces/report-section-reader.interface.js';
import { dashboardRange, rangeLines } from '../report-range.js';
import {
  countLine,
  countText,
  countWord,
  defined,
  deltaText,
  moneyLine,
  percentLine,
  percentText,
} from '../report-text.js';

/** Categories shown: the biggest ones tell where the money is. */
const CATEGORIES_SHOWN = 5;

/** Services without bookings named in the answer; the rest are counted. */
const IDLE_SHOWN = 10;

/** «Услуги и товары» of the analytics screen: services numbers, categories, each service, services nobody booked. */
@Injectable()
export class ServicesReportSection implements ReportSectionReader {
  readonly section = ReportSection.SERVICES;

  constructor(
    private readonly report: ServicesReportService,
    private readonly factory: ServicesReportFactory,
    private readonly links: CabinetLinks,
  ) {}

  async read(request: ReportRequest): Promise<string[]> {
    const { location } = request;
    const data = await this.report.read(
      location.id,
      dashboardRange(request.period),
    );
    const { tiles, categories, services, idle, currency } =
      this.factory.build(data);
    const money = (value: number) => moneyText(value.toFixed(2), currency);
    const qty = tiles.productsQty;
    const idleNames = idle.services
      .slice(0, IDLE_SHOWN)
      .map((row) => row.title);
    return [
      ...rangeLines(data.range, request),
      defined(
        moneyLine(
          'Выручка услуг',
          tiles.servicesRevenue.value,
          tiles.servicesRevenue.previous,
          currency,
        ),
        'Завершённые визиты',
      ),
      defined(
        countLine(
          'Оказано услуг',
          tiles.servicesCount.value,
          tiles.servicesCount.previous,
        ),
        'Услуги в завершённых визитах',
      ),
      defined(
        moneyLine(
          'Средняя цена',
          tiles.avgPrice.value,
          tiles.avgPrice.previous,
          currency,
        ),
        'Выручка услуг на одну услугу',
      ),
      defined(
        `Продано товаров: ${quantityText(qty.value)}${qty.previous === null ? '' : `, было ${quantityText(qty.previous)}`}.`,
        'Штуки за вычетом возвратов',
      ),
      defined(
        percentLine(
          'Доля товаров',
          tiles.productsSharePct.value,
          tiles.productsSharePct.previous,
        ),
        'Товары в выручке услуг и товаров',
      ),
      categories.length > 0 &&
        `Категории: ${categories
          .slice(0, CATEGORIES_SHOWN)
          .map(
            (row) =>
              `${row.name ?? 'Без категории'} - ${money(row.revenue)} (${percentText(row.sharePct)})`,
          )
          .join(', ')}.`,
      services.length === 0 &&
        'Завершённых визитов с услугами в этом периоде нет.',
      ...services.slice(0, TOOL_PAGE_SIZE).map((row) => this.row(row, money)),
      services.length > TOOL_PAGE_SIZE &&
        `Показаны ${TOOL_PAGE_SIZE} услуг с наибольшей выручкой из ${services.length}.`,
      idle.services.length > 0 &&
        `Никто не записался за ${countWord(idle.days, 'день', 'дня', 'дней')}: ${idleNames.join(', ')}${idle.services.length > IDLE_SHOWN ? ` и ещё ${countText(idle.services.length - IDLE_SHOWN)}` : ''}.`,
      this.links.check(this.links.analytics(location.id, 'catalog')),
    ].filter((line): line is string => !!line);
  }

  private row(
    row: AnalyticsServiceRowDto,
    money: (value: number) => string,
  ): string {
    const change = deltaText(row.deltaPct);
    const facts = [
      `${countWord(row.count, 'раз', 'раза', 'раз')}`,
      `выручка ${money(row.revenue)}${change ? ` (${change})` : ''}`,
      `средняя цена ${money(row.avgPrice)}`,
      row.discountedPct > 0 &&
        `со скидкой ${percentText(row.discountedPct)} визитов`,
    ].filter(Boolean);
    return `${row.title}: ${facts.join(', ')} ${idTail({ service_id: row.serviceId })}`;
  }
}
