import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasRequiredPermissions } from '../../../access/utils/has-required-permissions.js';
import { Read } from '../../../access/utils/permission.js';
import { LocationService } from '../../../location/services/location.service.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { ToolLocations } from '../../enums/tool-locations.enum.js';
import { periodText } from '../../format/date-text.js';
import { resolvePeriod } from '../../format/resolve-period.js';
import { locationIdInput, periodInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { INSIGHTS_TEXT } from './constants/insights-texts.js';
import { ReportSection } from './enums/report-section.enum.js';
import { ReportRequest } from './interfaces/report-request.interface.js';
import { ReportSectionReader } from './interfaces/report-section-reader.interface.js';
import { BookingsReportSection } from './report/bookings-report.section.js';
import { ClientsReportSection } from './report/clients-report.section.js';
import { LoyaltyReportSection } from './report/loyalty-report.section.js';
import { MoneyReportSection } from './report/money-report.section.js';
import { OverviewReportSection } from './report/overview-report.section.js';
import { ProductsReportSection } from './report/products-report.section.js';
import { ServicesReportSection } from './report/services-report.section.js';
import { SourcesReportSection } from './report/sources-report.section.js';
import { StaffReportSection } from './report/staff-report.section.js';
import { WeekReportSection } from './report/week-report.section.js';
import { countText } from './report-text.js';

/** Locations one overview compares at most. */
const OVERVIEW_LOCATIONS_MAX = 20;

const input = z.object({
  section: z
    .enum(ReportSection)
    .describe(
      'overview: revenue, visits, average check, occupancy, repeat visits, cancellations and what moved the revenue. week: the current week against a usual one (ignores the period). money: cash, card and revenue without a marked method. bookings, staff, services, products, clients, sources (where bookings come from), loyalty (certificates, abonements, clients whose abonement ends soon).',
    ),
  location_id: locationIdInput,
  location_ids: z
    .array(z.uuid())
    .min(1)
    .max(OVERVIEW_LOCATIONS_MAX)
    .optional()
    .describe(
      'section=overview only: compare these locations, one line each. Without location_id and location_ids the overview compares every connected location.',
    ),
  ...periodInput,
});

type Input = z.infer<typeof input>;

/**
 * get_report: the analytics screens as plain Russian lines. Each section reads the same services and factories as its
 * cabinet endpoint, so every number equals the cabinet; the server compares periods and words the changes.
 */
@Injectable()
export class GetReportTool implements AssistantTool<Input> {
  readonly name = 'get_report';
  readonly description =
    'How the business goes: a report of one section of the Klendo analytics for a period, with the comparison to the previous period already worded, the definition of each number and a link to check it in Klendo. Numbers are final: retell them, do not recompute. For "which location did better" call section=overview without location_id.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = [Read(Claim.ANALYTICS_LOCATION)];
  readonly locations = ToolLocations.MANY;
  private readonly sections: ReadonlyMap<ReportSection, ReportSectionReader>;

  constructor(
    private readonly locationService: LocationService,
    private readonly overview: OverviewReportSection,
    week: WeekReportSection,
    money: MoneyReportSection,
    bookings: BookingsReportSection,
    staff: StaffReportSection,
    services: ServicesReportSection,
    products: ProductsReportSection,
    clients: ClientsReportSection,
    sources: SourcesReportSection,
    loyalty: LoyaltyReportSection,
  ) {
    this.sections = new Map(
      [
        overview,
        week,
        money,
        bookings,
        staff,
        services,
        products,
        clients,
        sources,
        loyalty,
      ].map((reader) => [reader.section, reader]),
    );
  }

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const compare =
      input.section === ReportSection.OVERVIEW &&
      !input.location_id &&
      (input.location_ids ?? ctx.locationIds).length > 1;
    if (compare)
      return this.compare(input, input.location_ids ?? ctx.locationIds, ctx);

    const locationId =
      input.location_id ??
      input.location_ids?.[0] ??
      (ctx.locationIds.length === 1 ? ctx.locationIds[0] : undefined);
    if (!locationId)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    if (!ctx.locationIds.includes(locationId))
      return toolError(
        TOOL_TEXT.locationNotConnected,
        'LOCATION_NOT_CONNECTED',
      );
    if (!this.allowed(ctx, locationId))
      return toolError(TOOL_TEXT.forbidden, 'FORBIDDEN');
    const location =
      ctx.location?.id === locationId
        ? ctx.location
        : await this.locationService.findById(locationId);
    const request = this.request(input, location, ctx);
    if (!request)
      return toolError(INSIGHTS_TEXT.invalidPeriod, 'INVALID_PERIOD');
    return toolText(await this.sections.get(input.section)!.read(request));
  }

  /** «Какой филиал сработал лучше»: one overview line per connected location the person may see analytics of. */
  private async compare(
    input: Input,
    ids: readonly string[],
    ctx: ToolRunContext,
  ): Promise<ToolResult> {
    if (ids.some((id) => !ctx.locationIds.includes(id)))
      return toolError(
        TOOL_TEXT.locationNotConnected,
        'LOCATION_NOT_CONNECTED',
      );
    const allowed = ids.filter((id) => this.allowed(ctx, id));
    if (!allowed.length) return toolError(TOOL_TEXT.forbidden, 'FORBIDDEN');
    const locations = await Promise.all(
      allowed.map((id) => this.locationService.findById(id)),
    );
    const requests = locations.map((location) =>
      this.request(input, location, ctx),
    );
    if (requests.some((request) => !request))
      return toolError(INSIGHTS_TEXT.invalidPeriod, 'INVALID_PERIOD');
    const first = requests[0]!;
    const lines = await Promise.all(
      requests.map((request) => this.overview.line(request!)),
    );
    const hidden = ids.length - allowed.length;
    return toolText([
      `Обзор по филиалам, ${periodText(first.period.from, first.period.toExclusive, first.location.timezone, ctx.now)}. Выручка: услуги, товары, сертификаты и абонементы. Визиты: завершённые записи. Загрузка: какую часть рабочего времени заняли записи.`,
      first.period.unfinished && 'Сегодняшний день ещё не закончился.',
      ...lines,
      hidden > 0 &&
        `Ещё ${countText(hidden)} из подключённых филиалов без доступа к аналитике.`,
      'Подробнее по одному филиалу - section=overview с location_id.',
    ]);
  }

  private request(
    input: Input,
    location: Location,
    ctx: ToolRunContext,
  ): ReportRequest | null {
    const period = resolvePeriod(input, location.timezone, ctx.now);
    return period ? { location, word: input.period, period, ctx } : null;
  }

  /** The executor checks a MANY tool only somewhere in the connection; each location read is checked here. */
  private allowed(ctx: ToolRunContext, locationId: string): boolean {
    return hasRequiredPermissions(ctx.user, this.permissions, {
      brandId: ctx.brandId,
      locationId,
    });
  }
}
