import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { Read, Write } from '../../../access/utils/permission.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { BookingSearchRequestDto } from '../../../bookings/dto/booking-search-request.dto.js';
import { BookingSearchOrderBy } from '../../../bookings/enums/booking-search-order-by.enum.js';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { ClientPhoneAccessService } from '../../../clients/finder/services/client-phone-access.service.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { TOOL_PAGE_SIZE } from '../../constants/tool-limits.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { ToolPeriod } from '../../enums/tool-period.enum.js';
import { periodText } from '../../../../shared/time/date-text.js';
import { pageText } from '../../format/page-text.js';
import { resolvePeriod } from '../../format/resolve-period.js';
import {
  dayInput,
  locationIdInput,
  pageInput,
} from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import {
  locationRequired,
  toolError,
  toolText,
} from '../../utils/tool-result.js';
import { labelOf } from '../../../../shared/i18n/label-of.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { RATE_LIMITED } from '../../constants/tool-error-messages.js';
import {
  NARROW_SEARCH_HINT,
  WHOLE_PHONES_OVER,
} from '../../constants/narrow-search-texts.js';
import { bookingLine, bookingRecords } from './booking-line.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { AiSection } from '../../enums/ai-section.enum.js';
import { sectionPermissions } from '../../utils/tool-access.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';

const input = z.object({
  location_id: locationIdInput,
  period: z
    .enum(ToolPeriod)
    .optional()
    .describe(
      'Visit days. Default: today, and with search, client_id or status PENDING everything from today on. Weeks start on Monday; this_week and this_month include future days. "custom" needs from and to.',
    ),
  from: dayInput
    .optional()
    .describe('First visit day of "custom", YYYY-MM-DD.'),
  to: dayInput
    .optional()
    .describe('Last visit day of "custom", inclusive, YYYY-MM-DD.'),
  status: z
    .enum(BookingStatus)
    .optional()
    .describe(
      'Only this status. PENDING: requests that wait for an answer of the salon (заявки).',
    ),
  staff_id: z.uuid().optional().describe('Only visits of this staff member.'),
  client_id: z.uuid().optional().describe('Only visits of this client.'),
  search: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .optional()
    .describe('Client name, phone or booking number.'),
  page: pageInput,
});

type Input = z.infer<typeof input>;

/** The bookings list of the cabinet with its filters, 20 a page. */
@Injectable()
export class ListBookingsTool implements AssistantTool<Input> {
  readonly name = 'list_bookings';
  readonly description =
    'Bookings of one location by visit day, status, staff, client or a search by client name or phone, 20 per page, by start time, with the total: to count or compare a period ask for the whole period at once, never day by day. Each line ends with booking_id, version and client_id.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = sectionPermissions(AiSection.BOOKINGS);

  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly phones: ClientPhoneAccessService,
    private readonly links: CabinetLinks,
    private readonly locale: LocaleService,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location) return locationRequired();
    const { id: locationId, timezone, currency } = location;
    // Asked about a client or the unanswered requests without a day, a person means the visits ahead, not only today.
    const asked =
      input.period ?? (input.from || input.to ? ToolPeriod.CUSTOM : undefined);
    const isAhead =
      !asked &&
      !!(
        input.search ||
        input.client_id ||
        input.status === BookingStatus.PENDING
      );
    const period = resolvePeriod(
      { ...input, period: asked ?? ToolPeriod.TODAY },
      timezone,
      ctx.now,
      true,
    );
    if (!period)
      return toolError(
        'Для period=custom укажите from и to в формате ГГГГ-ММ-ДД, from не позже to.',
        'INVALID_INPUT',
      );
    const lastDay = isAhead
      ? undefined
      : TimeUtils.addDaysStr(period.toExclusive, -1);
    const ownStaffId = await this.access.readStaffId(ctx.user, locationId);
    const hidesPhones = this.hidesPhones(ctx, location);
    if (
      hidesPhones &&
      input.search &&
      !(await this.phones.mayTry(
        ctx.user.sub,
        input.search,
        await this.phones.reach(ctx.user, location.brandId),
      ))
    )
      return toolError(WHOLE_PHONES_OVER, RATE_LIMITED);
    const { items, totalItems } = await this.bookings.search(
      locationId,
      validateDto(BookingSearchRequestDto, {
        startDateFrom: period.from,
        startDateTo: lastDay,
        status: input.status,
        staffIds: input.staff_id ? [input.staff_id] : undefined,
        clientId: input.client_id,
        search: input.search,
        page: input.page,
        pageSize: TOOL_PAGE_SIZE,
        orderBy: BookingSearchOrderBy.START_AT,
        orderDirection: OrderDirection.ASC,
      }),
      ownStaffId,
      hidesPhones,
    );

    const days = isAhead
      ? 'с сегодняшнего дня'
      : periodText(period.from, period.toExclusive, timezone, ctx.now);
    const statuses = this.locale.get().assistantBookingStatus;
    const filters = [
      input.status && `статус «${labelOf(statuses, input.status)}»`,
      input.staff_id && 'один сотрудник',
      input.client_id && 'один клиент',
      input.search && `поиск «${input.search}»`,
    ].filter(Boolean);
    const scope = {
      timezone,
      currency,
      now: ctx.now,
      withDay: period.from !== lastDay,
      statuses,
    };
    return toolText(
      [
        `Записи, ${location.name}, ${days}${filters.length ? `, ${filters.join(', ')}` : ''}.`,
        ownStaffId && 'Только ваши записи: у вас доступ к своим записям.',
        totalItems === 0 &&
          `Записей нет.${isAhead ? ' Прошедшие - с period=custom, from и to.' : ''}`,
        totalItems === 0 && hidesPhones && !!input.search && NARROW_SEARCH_HINT,
        ...items.map((booking) => bookingLine(booking, scope)),
        totalItems > 0 && pageText(input.page, items.length, totalItems),
        this.links.check(this.links.bookings(locationId)),
      ],
      { records: bookingRecords(items, scope) },
    );
  }

  /**
   * In the bot a person without the client base or all bookings of the location sees hidden numbers of other people's
   * clients: its AI finds them only by the last four digits or a whole number, as «Найти клиента» does.
   */
  private hidesPhones(ctx: ToolRunContext, location: Location): boolean {
    return (
      ctx.connectionId === null &&
      !hasPermission(ctx.user, Read(Claim.CLIENT), location.brandId) &&
      !hasPermission(ctx.user, Write(Claim.BOOKING), location.id)
    );
  }
}
