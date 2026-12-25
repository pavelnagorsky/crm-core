import { Injectable } from '@nestjs/common';
import { ClientsReportFactory } from '../../../../clients/analytics/factories/clients-report.factory.js';
import { ClientsReportService } from '../../../../clients/analytics/services/clients-report.service.js';
import { dayText } from '../../../../../shared/time/date-text.js';
import { idTail } from '../../../format/id-tail.js';
import { moneyText } from '../../../format/money-text.js';
import { CabinetLinks } from '../../../services/cabinet-links.service.js';
import { ReportSection } from '../enums/report-section.enum.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';
import { ReportSectionReader } from '../interfaces/report-section-reader.interface.js';
import { dashboardRange, rangeLines } from '../report-range.js';
import {
  countLine,
  countWord,
  daysText,
  defined,
  percentLine,
} from '../report-text.js';

/** «Клиенты» of the analytics screen: who came, new and returning, returns after the first visit, the best clients. */
@Injectable()
export class ClientsReportSection implements ReportSectionReader {
  readonly section = ReportSection.CLIENTS;

  constructor(
    private readonly report: ClientsReportService,
    private readonly factory: ClientsReportFactory,
    private readonly links: CabinetLinks,
  ) {}

  async read(request: ReportRequest): Promise<string[]> {
    const { location, ctx } = request;
    const data = await this.report.read(
      location.id,
      dashboardRange(request.period),
    );
    const { tiles, topClients, currency } = this.factory.build(data);
    const interval = tiles.avgIntervalDays;
    return [
      ...rangeLines(data.range, request),
      defined(
        countLine('Клиенты', tiles.clients.value, tiles.clients.previous),
        'Клиенты с завершённым визитом',
      ),
      defined(
        countLine(
          'Пришли впервые',
          tiles.newClients.value,
          tiles.newClients.previous,
        ),
        'Первый визит к вам был в этом периоде',
      ),
      defined(
        countLine(
          'Пришли снова',
          tiles.returningClients.value,
          tiles.returningClients.previous,
        ),
        'Были раньше и пришли в этом периоде',
      ),
      tiles.returnedPct &&
        defined(
          percentLine(
            'Вернулись за 60 дней',
            tiles.returnedPct.value,
            tiles.returnedPct.previous,
          ),
          'Кто пришёл впервые в прошлом периоде и пришёл снова за 60 дней',
        ),
      defined(
        `Между визитами: ${daysText(interval.value)}${interval.previous === null ? '' : `, было ${daysText(interval.previous)}`}.`,
        'Сколько дней проходит между визитами',
      ),
      topClients.length > 0 &&
        'Лучшие клиенты периода по сумме визитов и покупок:',
      ...topClients.map(
        (client) =>
          `${client.name}: ${countWord(client.visits, 'визит', 'визита', 'визитов')} на ${moneyText(client.amount.toFixed(2), currency)}, последний визит ${dayText(new Date(client.lastVisitAt), location.timezone, ctx.now)}${client.favouriteStaffName ? `, чаще всего у сотрудника ${client.favouriteStaffName}` : ''} ${idTail({ client_id: client.clientId })}`,
      ),
      this.links.check(this.links.analytics(location.id, 'clients')),
    ].filter((line): line is string => !!line);
  }
}
