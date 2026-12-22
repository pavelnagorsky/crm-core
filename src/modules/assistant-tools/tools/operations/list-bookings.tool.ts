import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read } from '../../../access/utils/permission.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { BookingSearchRequestDto } from '../../../bookings/dto/booking-search-request.dto.js';
import { BookingSearchOrderBy } from '../../../bookings/enums/booking-search-order-by.enum.js';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { TOOL_PAGE_SIZE } from '../../constants/tool-limits.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { ToolPeriod } from '../../enums/tool-period.enum.js';
import { periodText } from '../../format/date-text.js';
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
import { toolError, toolText } from '../../utils/tool-result.js';
import { BOOKING_STATUS_TEXT, bookingLine } from './booking-line.js';
import { cabinetLink } from './cabinet-link.js';

const input = z.object({
  location_id: locationIdInput,
  period: z
    .enum(ToolPeriod)
    .default(ToolPeriod.TODAY)
    .describe(
      'Visit days. Weeks start on Monday; this_week and this_month include future days. "custom" needs from and to.',
    ),
  from: dayInput
    .optional()
    .describe('First visit day of "custom", YYYY-MM-DD.'),
  to: dayInput
    .optional()
    .describe('Last visit day of "custom", inclusive, YYYY-MM-DD.'),
  status: z.enum(BookingStatus).optional().describe('Only this status.'),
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
    'Bookings of one location by visit day (default today), status, staff, client or a search by client name or phone, 20 per page, by start time. Each line ends with booking_id, version and client_id.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = [[Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)]];

  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly config: ConfigService,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const { id: locationId, timezone, currency } = location;
    const period = resolvePeriod(input, timezone, ctx.now, true);
    if (!period)
      return toolError(
        'Для period=custom укажите from и to в формате ГГГГ-ММ-ДД, from не позже to.',
        'INVALID_INPUT',
      );
    const lastDay = TimeUtils.addDaysStr(period.toExclusive, -1);
    const ownStaffId = await this.access.readStaffId(ctx.user, locationId);
    const { items, totalItems } = await this.bookings.search(
      locationId,
      plainToInstance(BookingSearchRequestDto, {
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
    );

    const days = periodText(period.from, period.toExclusive, timezone, ctx.now);
    const filters = [
      input.status && `статус «${BOOKING_STATUS_TEXT[input.status]}»`,
      input.staff_id && 'один сотрудник',
      input.client_id && 'один клиент',
      input.search && `поиск «${input.search}»`,
    ].filter(Boolean);
    const scope = {
      timezone,
      currency,
      now: ctx.now,
      withDay: period.from !== lastDay,
    };
    return toolText([
      `Записи, ${location.name}, ${days}${filters.length ? `, ${filters.join(', ')}` : ''}.`,
      ownStaffId && 'Только ваши записи: у вас доступ к своим записям.',
      totalItems === 0 ? 'Записей нет.' : null,
      ...items.map((booking) => bookingLine(booking, scope)),
      totalItems > 0 && pageText(input.page, items.length, totalItems),
      cabinetLink(this.config, locationId, '/bookings'),
    ]);
  }
}
