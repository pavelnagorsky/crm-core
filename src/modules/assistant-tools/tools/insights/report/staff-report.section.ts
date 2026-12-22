import { Injectable } from '@nestjs/common';
import { AnalyticsStaffRowDto } from '../../../../staff-insights/dto/analytics-staff-row.dto.js';
import { StaffReportFactory } from '../../../../staff-insights/factories/staff-report.factory.js';
import { StaffReportService } from '../../../../staff-insights/services/staff-report.service.js';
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
  decimalText,
  defined,
  deltaText,
  percentLine,
  percentText,
} from '../report-text.js';

/** «Сотрудники» of the analytics screen: the salon numbers and one line per staff member. */
@Injectable()
export class StaffReportSection implements ReportSectionReader {
  readonly section = ReportSection.STAFF;

  constructor(
    private readonly report: StaffReportService,
    private readonly factory: StaffReportFactory,
    private readonly links: CabinetLinks,
  ) {}

  async read(request: ReportRequest): Promise<string[]> {
    const { location } = request;
    const data = await this.report.read(
      location.id,
      dashboardRange(request.period),
    );
    const { tiles, rows, totals, currency } = this.factory.build(data);
    const money = (value: number) => moneyText(value.toFixed(2), currency);
    const change = deltaText(totals.revenueDeltaPct);
    return [
      ...rangeLines(data.range, request),
      `Выручка салона: ${money(totals.revenue)}${change ? `, ${change}` : ''}. Из неё без сотрудника - ${money(totals.withoutStaffRevenue)}: товары без продавца, сертификаты и абонементы.`,
      defined(
        percentLine(
          'Загрузка',
          tiles.avgOccupancyPct.value,
          tiles.avgOccupancyPct.previous,
        ),
        'Какая часть рабочего времени занята записями',
      ),
      defined(
        percentLine(
          'Пришли снова',
          tiles.repeatPct.value,
          tiles.repeatPct.previous,
        ),
        'Доля клиентов, которые уже были у этого сотрудника',
      ),
      defined(
        countLine(
          'Пришли впервые',
          tiles.newClients.value,
          tiles.newClients.previous,
        ),
        'Первый визит клиента был к этому сотруднику',
      ),
      tiles.avgRating !== null &&
        defined(
          `Рейтинг: ${decimalText(tiles.avgRating)}.`,
          'Средняя оценка сотрудников за всё время',
        ),
      defined(
        percentLine(
          'Отмены и неявки',
          tiles.cancelNoShowPct.value,
          tiles.cancelNoShowPct.previous,
        ),
        'Доля записей, которые не состоялись',
      ),
      rows.length === 0 &&
        'Сотрудников с визитами и рабочим временем в этом периоде нет.',
      ...rows.slice(0, TOOL_PAGE_SIZE).map((row) => this.row(row, money)),
      rows.length > TOOL_PAGE_SIZE &&
        `Показаны ${TOOL_PAGE_SIZE} сотрудников с наибольшей выручкой из ${rows.length}.`,
      this.links.check(this.links.analytics(location.id, 'staff')),
    ].filter((line): line is string => !!line);
  }

  private row(
    row: AnalyticsStaffRowDto,
    money: (value: number) => string,
  ): string {
    const change = deltaText(row.revenueDeltaPct);
    const facts = [
      `выручка ${money(row.revenue)}${change ? ` (${change})` : ''}`,
      `визитов ${countText(row.visits)}`,
      `средний чек ${money(row.avgCheck)}`,
      row.occupancyPct !== null && `загрузка ${percentText(row.occupancyPct)}`,
      `пришли впервые ${countText(row.newClients)}`,
      `пришли снова ${percentText(row.repeatPct)}`,
      `отмены и неявки ${countText(row.cancelNoShowCount)} (${percentText(row.cancelNoShowPct)})`,
      row.rating !== null && `рейтинг ${decimalText(row.rating)}`,
    ].filter(Boolean);
    return `${row.name}: ${facts.join(', ')} ${idTail({ staff_id: row.staffId })}`;
  }
}
