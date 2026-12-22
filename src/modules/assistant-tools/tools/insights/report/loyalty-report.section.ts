import { Injectable } from '@nestjs/common';
import { canReadBrandClients } from '../../../../access/utils/can-read-brand-clients.js';
import { ClientsService } from '../../../../clients/services/clients.service.js';
import { LoyaltyAnalyticsDto } from '../../../../dashboard/dto/loyalty-analytics.dto.js';
import { LocationLoyaltyAnalyticsService } from '../../../../dashboard/services/loyalty-analytics.service.js';
import {
  MAILING_ABONEMENT_ENDING_DAYS,
  MAILING_ABONEMENT_ENDING_VISITS,
} from '../../../../mailings/constants/mailing.constants.js';
import { MailingAudienceService } from '../../../../mailings/services/mailing-audience.service.js';
import { CabinetLinks } from '../../../services/cabinet-links.service.js';
import { clientLine } from '../client-line.js';
import { ReportSection } from '../enums/report-section.enum.js';
import { MetricValue } from '../interfaces/metric-value.interface.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';
import { ReportSectionReader } from '../interfaces/report-section-reader.interface.js';
import {
  audienceContext,
  noAudienceFilters,
} from '../mailing-audience-input.js';
import { dashboardRange, rangeLines } from '../report-range.js';
import { countText, countWord, defined, moneyLine } from '../report-text.js';

/** Clients with an ending abonement named in the answer; the rest are counted. */
const ENDING_SHOWN = 10;

/**
 * «Лояльность» of the analytics screen: certificates and abonements sold, used, burnt and owed, and the clients whose
 * abonement ends soon by the rule of the «Абонемент заканчивается» mailing filter.
 */
@Injectable()
export class LoyaltyReportSection implements ReportSectionReader {
  readonly section = ReportSection.LOYALTY;

  constructor(
    private readonly analytics: LocationLoyaltyAnalyticsService,
    private readonly audience: MailingAudienceService,
    private readonly clients: ClientsService,
    private readonly links: CabinetLinks,
  ) {}

  async read(request: ReportRequest): Promise<string[]> {
    const { location } = request;
    const [analytics, ending] = await Promise.all([
      this.analytics.read(location.id, dashboardRange(request.period)),
      this.endingLines(request),
    ]);
    const { tiles, abonements, currency } =
      LoyaltyAnalyticsDto.fromAnalytics(analytics);
    const kpi = (label: string, value: MetricValue) =>
      moneyLine(label, value.value, value.previous, currency);
    return [
      ...rangeLines(analytics.range, request),
      defined(
        `${kpi('Продано', tiles.sold)} Сертификатов ${countText(tiles.soldCount.certificates)}, абонементов ${countText(tiles.soldCount.abonements)}.`,
        'Сертификаты и абонементы, проданные в этом филиале',
      ),
      defined(
        `${kpi('Использовано', tiles.redeemed)} Оплат сертификатами ${countText(tiles.redeemedCounts.payments)}, визитов по абонементам ${countText(tiles.redeemedCounts.visits)}.`,
        'Услуги и товары в этом филиале, оплаченные сертификатами и абонементами',
      ),
      defined(
        kpi('Сгорело', tiles.expired),
        'Истёк срок. Остаток уже учтён в выручке',
      ),
      defined(
        kpi('Остаток на конец', tiles.closing),
        'Столько услуг вы ещё должны оказать',
      ),
      abonements.visitsLeft > 0 &&
        `По абонементам этого филиала осталось ${countWord(abonements.visitsLeft, 'визит', 'визита', 'визитов')} у ${countWord(abonements.clientsWithVisitsLeft, 'клиента', 'клиентов', 'клиентов')}. Сейчас, без учёта периода.`,
      ...ending,
      this.links.check(this.links.analytics(location.id, 'loyalty')),
    ].filter((line): line is string => !!line);
  }

  /** Clients whose last visit was here and whose abonement ends soon; names only for those who may read clients. */
  private async endingLines({
    location,
    ctx,
  }: ReportRequest): Promise<string[]> {
    const entries = await this.audience.audience(
      audienceContext(location.brandId, [location]),
      { ...noAudienceFilters(), abonementEnding: true },
      ctx.now,
    );
    const rule = `остался ${countWord(MAILING_ABONEMENT_ENDING_VISITS, 'визит', 'визита', 'визитов')} или срок кончается в ближайшие ${countWord(MAILING_ABONEMENT_ENDING_DAYS, 'день', 'дня', 'дней')}`;
    if (!entries.length)
      return [`Скоро закончится абонемент: ни у кого (${rule}).`];
    const head = `Скоро закончится абонемент у ${countWord(entries.length, 'клиента', 'клиентов', 'клиентов')}: ${rule}. Последний визит был в этом филиале.`;
    if (!canReadBrandClients(ctx.user, location.brandId)) return [head];
    const shown = entries.slice(0, ENDING_SHOWN).map((entry) => entry.clientId);
    const contacts = await this.clients.contactsInBrand(
      location.brandId,
      shown,
    );
    return [
      head,
      ...shown.flatMap((id) => {
        const client = contacts.get(id);
        return client ? [clientLine(client)] : [];
      }),
      entries.length > ENDING_SHOWN &&
        `И ещё ${countText(entries.length - ENDING_SHOWN)}: список - в find_clients с фильтром abonement_ending.`,
    ].filter((line): line is string => !!line);
  }
}
