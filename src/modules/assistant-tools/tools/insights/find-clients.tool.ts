import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { canReadBrandClients } from '../../../access/utils/can-read-brand-clients.js';
import { Read } from '../../../access/utils/permission.js';
import { ClientSearchOrderBy } from '../../../clients/enums/client-search-order-by.enum.js';
import { ClientSegment } from '../../../clients/enums/client-segment.enum.js';
import { ClientFinderService } from '../../../clients/finder/services/client-finder.service.js';
import { ClientPhoneAccessService } from '../../../clients/finder/services/client-phone-access.service.js';
import { ClientListEntry } from '../../../clients/interfaces/client-list-entry.interface.js';
import { ClientListService } from '../../../clients/services/client-list.service.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { MailingFutureBookingFilter } from '../../../mailings/enums/mailing-future-booking-filter.enum.js';
import { MailingAudienceService } from '../../../mailings/services/mailing-audience.service.js';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { isPhoneSearchable } from '../../../../shared/phone/phone-search-patterns.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { TOOL_PAGE_SIZE } from '../../constants/tool-limits.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { ToolLocations } from '../../enums/tool-locations.enum.js';
import { dayText } from '../../../../shared/time/date-text.js';
import { pageText } from '../../format/page-text.js';
import { dayInput, pageInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import {
  locationNotConnected,
  toolError,
  toolText,
} from '../../utils/tool-result.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { RATE_LIMITED } from '../../constants/tool-error-messages.js';
import {
  NARROW_SEARCH_HINT,
  WHOLE_PHONES_OVER,
} from '../../constants/narrow-search-texts.js';
import { clientLine, clientRecords } from './client-line.js';
import { INSIGHTS_TEXT } from './constants/insights-texts.js';
import {
  audienceContext,
  noAudienceFilters,
} from './mailing-audience-input.js';
import { countText, countWord } from './report-text.js';
import { AiSection } from '../../enums/ai-section.enum.js';
import { sectionPermissions } from '../../utils/tool-access.js';

/** Pages of find_clients a connection may read a day: a search, never a dump of the base. */
const FIND_CLIENTS_DAILY_PAGES = 50;

/** Tabs of the client list, as the model names them. */
const SEGMENTS = {
  new: ClientSegment.NEW,
  regular: ClientSegment.REGULAR,
  sleeping: ClientSegment.SLEEPING,
  gone: ClientSegment.GONE,
  no_visits: ClientSegment.NO_VISITS,
  birthdays: ClientSegment.BIRTHDAYS,
} as const;

const ids = z.array(z.uuid()).min(1).max(20);

const input = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe(
      'Name or phone digits. For a person without the client base: the start of a name, the last 4 digits or a whole number.',
    ),
  segment: z
    .enum(Object.keys(SEGMENTS) as [keyof typeof SEGMENTS])
    .optional()
    .describe(
      'Client list tab: new (first visit in 30 days), regular (3+ visits), sleeping (away twice their usual interval), gone (away over 180 days), no_visits, birthdays (next 30 days).',
    ),
  service_ids: ids
    .optional()
    .describe(
      'Had a completed visit with one of these services (list_services).',
    ),
  staff_ids: ids
    .optional()
    .describe(
      'Had a completed visit with one of these staff members (list_staff).',
    ),
  last_visit_from: dayInput
    .optional()
    .describe('Last visit on or after this day.'),
  last_visit_to: dayInput
    .optional()
    .describe('Last visit on or before this day.'),
  future_booking: z
    .enum(['yes', 'no'])
    .optional()
    .describe('no: clients without a future booking; yes: with one.'),
  abonement_ending: z
    .boolean()
    .optional()
    .describe('An active abonement with 1 visit left or ending in 14 days.'),
  page: pageInput,
});

type Input = z.infer<typeof input>;

/**
 * find_clients: the client search of the booking dialog (name or phone) and the filters of a one-off mailing (service,
 * staff, last visit, future booking, abonement ending), or a tab of the client list. Mailing filters count clients
 * whose last visit was at a connected location.
 */
@Injectable()
export class FindClientsTool implements AssistantTool<Input> {
  readonly name = 'find_clients';
  readonly description =
    'Find clients of the salon by name or phone, or list clients by a segment or by the filters of a mailing: service, staff member, last visit dates, future booking, ending abonement; by filters the longest away come first with the day of the last visit. "Who came to a staff member for a service" is staff_ids plus service_ids, over all time unless the person names dates: never rebuild it from bookings. Name the clients of the page in the answer, with the total. Without any input: only how many clients there are in all. Several matches of a name are all returned, ask the person which one. Each line ends with client_id for get_client. 20 per page, limited pages a day.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  /** As `ClientReadGuard`; `run` checks `canReadBrandClients` on top, which also asks for the brand membership. */
  readonly permissions = sectionPermissions(AiSection.CLIENTS);
  readonly locations = ToolLocations.MANY;
  readonly dailyLimit = FIND_CLIENTS_DAILY_PAGES;

  constructor(
    private readonly locationService: LocationService,
    private readonly clientList: ClientListService,
    private readonly finder: ClientFinderService,
    private readonly phones: ClientPhoneAccessService,
    private readonly clients: ClientsService,
    private readonly mailingAudience: MailingAudienceService,
    private readonly links: CabinetLinks,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const brandId = ctx.brandId!;
    if (!canReadBrandClients(ctx.user, brandId))
      return toolError(INSIGHTS_TEXT.clientsForbidden, 'FORBIDDEN');
    const filtered =
      !!input.service_ids ||
      !!input.staff_ids ||
      !!input.last_visit_from ||
      !!input.last_visit_to ||
      !!input.future_booking ||
      !!input.abonement_ending;
    if (
      (filtered || input.segment || !input.query) &&
      !hasPermission(ctx.user, Read(Claim.CLIENT), brandId)
    )
      return toolError(INSIGHTS_TEXT.clientFiltersForbidden, 'FORBIDDEN');
    if (filtered && input.segment)
      return toolError(INSIGHTS_TEXT.segmentWithFilters, 'INVALID_INPUT');
    if (filtered && input.query)
      return toolError(INSIGHTS_TEXT.queryWithFilters, 'INVALID_INPUT');
    if (!filtered && !input.segment && !input.query) return this.total(brandId);

    const connected = (await this.locationService.listByBrand(brandId)).filter(
      (location) => ctx.locationIds.includes(location.id),
    );
    if (!connected.length) return locationNotConnected();
    if (filtered) return this.byFilters(input, connected, ctx);
    // The bot shows a master only the numbers of their own clients, so its AI gives no way to guess the others. An
    // administrator of Klendo reads every client in the cabinet: there is nothing to guess.
    const narrow =
      ctx.connectionId === null &&
      !hasPermission(ctx.user, Read(Claim.CLIENT), brandId);
    return narrow
      ? this.byNarrowSearch(input, connected, ctx)
      : this.bySearch(input, connected[0], ctx);
  }

  /** «Сколько у нас клиентов?» */
  private async total(brandId: string): Promise<ToolResult> {
    const { totalItems } = await this.clientList.page(brandId, {}, 1, 1);
    return toolText(
      `Всего клиентов в базе бизнеса: ${totalItems}. Чтобы увидеть их, укажите query (имя или телефон), segment или фильтр.`,
    );
  }

  /** The client list: a typed name or phone, or a tab; brand clients, as in the booking dialog. */
  private async bySearch(
    input: Input,
    location: Location,
    ctx: ToolRunContext,
  ): Promise<ToolResult> {
    const brandId = ctx.brandId!;
    const query = input.query;
    const digits = query?.replace(regularExpressions.nonDigit, '') ?? '';
    const phone =
      query &&
      regularExpressions.phoneLike.test(query) &&
      isPhoneSearchable(digits)
        ? digits
        : undefined;
    const segment = input.segment ? SEGMENTS[input.segment] : undefined;
    const { items, totalItems } = await this.clientList.page(
      brandId,
      {
        search: phone ? undefined : query,
        phone,
        segment,
        today: TimeUtils.zonedDateStr(ctx.now, location.timezone),
        ...(segment &&
          !query && {
            orderBy: ClientSearchOrderBy.LAST_VISIT_AT,
            orderDirection: OrderDirection.DESC,
          }),
      },
      input.page,
      TOOL_PAGE_SIZE,
    );
    if (totalItems === 0)
      return toolText(
        query
          ? `Клиентов по запросу «${query}» не нашлось. Проверьте написание или последние цифры телефона.`
          : 'В этом сегменте клиентов нет.',
      );
    return toolText(
      [
        ...items.map((entry) => this.listLine(entry, location, ctx.now)),
        pageText(input.page, items.length, totalItems),
        this.links.check(this.links.clients(brandId)),
      ],
      {
        records: clientRecords(
          items.map(({ client, activity }) => ({
            ...client,
            lastVisit: activity?.lastVisitAt
              ? dayText(activity.lastVisitAt, location.timezone, ctx.now)
              : undefined,
          })),
        ),
      },
    );
  }

  /** The search of the bot: the start of a name, the last four digits of a number or the whole of it. */
  private async byNarrowSearch(
    input: Input,
    connected: Location[],
    ctx: ToolRunContext,
  ): Promise<ToolResult> {
    const brandId = ctx.brandId!;
    const query = input.query!;
    const reach = await this.phones.reach(ctx.user, brandId);
    if (!(await this.phones.mayTry(ctx.user.sub, query, reach)))
      return toolError(WHOLE_PHONES_OVER, RATE_LIMITED);
    const { timezone } = connected[0];
    const { items, totalItems } = await this.finder.find({
      brandId,
      query,
      reach,
      locationIds: connected.map(({ id }) => id),
      timezone,
      now: ctx.now,
      page: input.page,
      pageSize: TOOL_PAGE_SIZE,
    });
    if (totalItems === 0)
      return toolText(
        `Клиентов по запросу «${query}» не нашлось. ${NARROW_SEARCH_HINT}`,
      );
    return toolText(
      [
        ...items.map((client) =>
          clientLine({ ...client, phone: null }, [
            visitsText(client, timezone, ctx.now),
          ]),
        ),
        pageText(input.page, items.length, totalItems),
        this.links.check(this.links.clients(brandId)),
      ],
      {
        records: clientRecords(
          items.map((client) => ({
            ...client,
            lastVisit:
              client.lastVisitAt === null
                ? undefined
                : dayText(client.lastVisitAt, timezone, ctx.now),
          })),
        ),
      },
    );
  }

  /** The audience of a one-off mailing over the connected locations, read 20 at a time. */
  private async byFilters(
    input: Input,
    connected: Location[],
    ctx: ToolRunContext,
  ): Promise<ToolResult> {
    const brandId = ctx.brandId!;
    const entries = await this.mailingAudience.audience(
      audienceContext(brandId, connected),
      {
        ...noAudienceFilters(),
        serviceIds: input.service_ids ?? [],
        staffIds: input.staff_ids ?? [],
        lastVisitFrom: input.last_visit_from ?? null,
        lastVisitTo: input.last_visit_to ?? null,
        futureBooking:
          input.future_booking === 'yes'
            ? MailingFutureBookingFilter.YES
            : input.future_booking === 'no'
              ? MailingFutureBookingFilter.NO
              : MailingFutureBookingFilter.ANY,
        abonementEnding: input.abonement_ending ?? false,
      },
      ctx.now,
    );
    if (!entries.length)
      return toolText(
        'Под эти условия клиентов нет. Считаем клиентов с завершённым визитом, последний визит - в подключённых филиалах.',
      );
    const start = (input.page - 1) * TOOL_PAGE_SIZE;
    const page = entries
      .sort(
        (a, b) =>
          a.lastVisitAt.getTime() - b.lastVisitAt.getTime() ||
          (a.clientId < b.clientId ? -1 : 1),
      )
      .slice(start, start + TOOL_PAGE_SIZE);
    const contacts = await this.clients.contactsInBrand(
      brandId,
      page.map((entry) => entry.clientId),
    );
    const timezones = new Map(connected.map((row) => [row.id, row.timezone]));
    const lines = page.flatMap(({ clientId, locationId, lastVisitAt }) => {
      const client = contacts.get(clientId);
      const timezone = timezones.get(locationId) ?? connected[0].timezone;
      return client
        ? [
            clientLine(client, [
              `последний визит ${dayText(lastVisitAt, timezone, ctx.now)}`,
            ]),
          ]
        : [];
    });
    return toolText(
      [
        `Клиентов под эти условия: ${countText(entries.length)}. Считаем клиентов с завершённым визитом, последний визит - в подключённых филиалах. Сначала те, кто не был дольше.`,
        ...lines,
        pageText(input.page, lines.length, entries.length),
      ],
      { records: clientRecords([...contacts.values()]) },
    );
  }

  private listLine(
    { client, activity }: ClientListEntry,
    { timezone }: Location,
    now: Date,
  ): string {
    return clientLine(client, [
      visitsText(
        {
          visitsCount: activity?.visitsCount ?? 0,
          lastVisitAt: activity?.lastVisitAt ?? null,
        },
        timezone,
        now,
      ),
    ]);
  }
}

function visitsText(
  {
    visitsCount,
    lastVisitAt,
  }: { visitsCount: number; lastVisitAt: Date | null },
  timezone: string,
  now: Date,
): string {
  return visitsCount && lastVisitAt
    ? `${countWord(visitsCount, 'визит', 'визита', 'визитов')}, последний ${dayText(lastVisitAt, timezone, now)}`
    : 'визитов ещё не было';
}
