import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { Read } from '../../../access/utils/permission.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { BookingSearchRequestDto } from '../../../bookings/dto/booking-search-request.dto.js';
import { BookingSummaryRequestDto } from '../../../bookings/dto/booking-summary-request.dto.js';
import { BookingSearchOrderBy } from '../../../bookings/enums/booking-search-order-by.enum.js';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum.js';
import { BookingSummary } from '../../../bookings/interfaces/booking-summary.interface.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { CalendarViewFacade } from '../../../calendar/api/calendar-view.facade.js';
import { CalendarEventItemDto } from '../../../calendar/dto/calendar-event-item.dto.js';
import { GetCalendarRequestDto } from '../../../calendar/dto/get-calendar-request.dto.js';
import { CalendarItemType } from '../../../calendar/enums/calendar-item-type.enum.js';
import { CalendarLoadDay } from '../../../occupancy/interfaces/calendar-load-day.interface.js';
import { OccupancyReadService } from '../../../occupancy/services/occupancy-read.service.js';
import { OverviewAttentionService } from '../../../overview/services/overview-attention.service.js';
import { attentionScope } from '../../../overview/utils/attention-scope.js';
import { StaffScope } from '../../../staff/enums/staff-scope.enum.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { TOOL_PAGE_SIZE } from '../../constants/tool-limits.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { idTail } from '../../format/id-tail.js';
import { moneyText } from '../../format/money-text.js';
import { dayInput, locationIdInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { attentionLine } from './attention-lines.js';
import { labelOf } from '../../../../shared/i18n/label-of.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { blockLine } from './block-line.js';
import { bookingLine } from './booking-line.js';
import { durationText, weekdayDayText } from './day-words.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { AiSection } from '../../enums/ai-section.enum.js';
import { sectionPermissions } from '../../utils/tool-sections.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';

const input = z.object({
  location_id: locationIdInput,
  date: dayInput
    .optional()
    .describe('Day YYYY-MM-DD in the location time zone. Default: today.'),
});

type Input = z.infer<typeof input>;

const STATUS_ORDER = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
];

/** One day of a location as the calendar and the dashboard show it: totals, staff load, free windows, bookings. */
@Injectable()
export class GetDayTool implements AssistantTool<Input> {
  readonly name = 'get_day';
  readonly description =
    'A day of one location (default today): booking counts by status, expected revenue, load, each staff member shift with load, free windows and closed time (block_id for unblock_time), the bookings of the day (first 20) and, for today, what needs attention (requests, low stock, unanswered reviews).';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = sectionPermissions(AiSection.BOOKINGS);

  constructor(
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly occupancy: OccupancyReadService,
    private readonly overview: OverviewAttentionService,
    private readonly staff: StaffService,
    private readonly calendarView: CalendarViewFacade,
    private readonly links: CabinetLinks,
    private readonly locale: LocaleService,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const { id: locationId, timezone, currency } = location;
    const today = TimeUtils.zonedDateStr(ctx.now, timezone);
    const day = input.date ?? today;
    const ownStaffId = await this.access.readStaffId(ctx.user, locationId);
    const range = { startDateFrom: day, startDateTo: day };

    const [summary, load, page, attention, calendar] = await Promise.all([
      this.bookings.daySummary(
        locationId,
        validateDto(BookingSummaryRequestDto, range),
        ownStaffId,
      ),
      this.occupancy.calendarLoad(
        locationId,
        day,
        day,
        ownStaffId ? [ownStaffId] : undefined,
        ctx.now,
        hasPermission(
          ctx.user,
          Read(Claim.ANALYTICS_LOCATION),
          locationId,
          true,
        ),
        StaffScope.PERFORMERS,
      ),
      this.bookings.search(
        locationId,
        validateDto(BookingSearchRequestDto, {
          ...range,
          page: 1,
          pageSize: TOOL_PAGE_SIZE,
          orderBy: BookingSearchOrderBy.START_AT,
          orderDirection: OrderDirection.ASC,
        }),
        ownStaffId,
      ),
      day === today &&
      hasPermission(ctx.user, Read(Claim.BOOKING), locationId, true)
        ? this.overview.attention(
            locationId,
            attentionScope(ctx.user, locationId, location.brandId),
            ctx.now,
          )
        : [],
      this.calendarView.getCalendar(
        locationId,
        validateDto(GetCalendarRequestDto, {
          from: day,
          to: day,
          staffIds: ownStaffId ? [ownStaffId] : undefined,
        }),
      ),
    ]);
    const blocks = calendar.events.filter(
      (event) => event.type === CalendarItemType.BLOCK && event.date === day,
    );
    const [loadDay] = load.days;
    const names = await this.staff.namesByIds(
      loadDay.staff.map((member) => member.staffId),
    );

    const statuses = this.locale.get().assistantBookingStatus;
    const scope = {
      timezone,
      currency,
      now: ctx.now,
      withDay: false,
      statuses,
    };
    const shown = page.items.length;
    return toolText([
      `${location.name}, ${weekdayDayText(day, timezone, ctx.now)}${day === today ? ' (сегодня)' : ''}.`,
      ownStaffId && 'Только ваши записи: у вас доступ к своим записям.',
      ...this.summaryLines(summary, loadDay, currency, statuses),
      ...this.locationBlockLines(blocks),
      ...this.staffLines(loadDay, names, blocks, day >= today),
      summary.count > 0 && 'Записи:',
      ...page.items.map((booking) => bookingLine(booking, scope)),
      page.totalItems > shown &&
        `Показано ${shown} из ${page.totalItems}. Остальные - в list_bookings с period=custom, from=${day}, to=${day}, page=2.`,
      attention.length > 0 && 'Требует внимания:',
      ...attention.map((item) => `- ${attentionLine(item, timezone, ctx.now)}`),
      this.links.check(this.links.calendar(locationId, day)),
    ]);
  }

  private summaryLines(
    summary: BookingSummary,
    load: CalendarLoadDay,
    currency: string,
    statuses: Record<string, string>,
  ): string[] {
    const loadLine =
      load.workMinutes > 0
        ? `Загрузка: ${load.loadPercent}%. Какую часть рабочего времени заняли записи.`
        : 'Рабочих смен в этот день нет.';
    if (summary.count === 0) return ['Записей нет.', loadLine];
    const counts = STATUS_ORDER.flatMap((status) => {
      const row = summary.statusCounts.find((entry) => entry.status === status);
      return row?.count
        ? [`${labelOf(statuses, status).toLowerCase()} - ${row.count}`]
        : [];
    });
    return [
      `Записей: ${summary.count}: ${counts.join(', ')}.`,
      `Ожидаемая выручка за услуги: ${moneyText(summary.servicesTotal, currency)}, без отмен и неявок. Завершено на ${moneyText(summary.completedTotal, currency)}.`,
      loadLine,
    ];
  }

  /** Time closed for the whole location: shown, opened only in the cabinet. */
  private locationBlockLines(
    blocks: readonly CalendarEventItemDto[],
  ): string[] {
    const whole = blocks.filter((block) => !block.staffId);
    return whole.length
      ? [
          `Закрыто для всего филиала: ${whole.map((block) => `${block.startTime}-${block.endTime}${block.title ? ` «${block.title}»` : ''}`).join(', ')}.`,
        ]
      : [];
  }

  private staffLines(
    load: CalendarLoadDay,
    names: Map<string, string>,
    blocks: readonly CalendarEventItemDto[],
    upcoming: boolean,
  ): string[] {
    const working = load.staff.filter((member) => member.workMinutes > 0);
    if (!working.length) return [];
    return [
      upcoming && load.freeMinutesFromNow > 0
        ? `Сотрудники. Свободно всего ${durationText(load.freeMinutesFromNow)}, самое длинное окно ${durationText(load.longestWindow)}:`
        : 'Сотрудники:',
      ...working.map((member) => {
        const windows = !upcoming
          ? ''
          : member.freeWindows.length
            ? `Свободно: ${member.freeWindows.map((window) => `${window.start}-${window.end}`).join(', ')}.`
            : 'Свободных окон нет.';
        const closed = blocks
          .filter((block) => block.staffId === member.staffId)
          .map(blockLine);
        const closedText = closed.length
          ? ` Закрыто: ${closed.join('; ')}.`
          : '';
        return `${names.get(member.staffId) ?? 'Сотрудник'}: ${member.shiftStart}-${member.shiftEnd}, загрузка ${member.loadPercent}%.${windows ? ` ${windows}` : ''}${closedText} ${idTail({ staff_id: member.staffId })}`;
      }),
    ];
  }
}
