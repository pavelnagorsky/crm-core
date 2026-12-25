import { Injectable } from '@nestjs/common';
import { OrderItemType, ServiceKind } from '@prisma/client';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { Write } from '../../../access/utils/permission.js';
import { BookingsFacade } from '../../../bookings/bookings.facade.js';
import { BookingPricingRequestDto } from '../../../bookings/dto/booking-pricing-request.dto.js';
import { SessionSeats } from '../../../bookings/interfaces/session-seats.interface.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { CalendarViewFacade } from '../../../calendar/api/calendar-view.facade.js';
import { ManualAvailableSlotsRequestDto } from '../../../calendar/dto/manual-available-slots-request.dto.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { ServiceWithStaffCount } from '../../../services/catalog/interfaces/service-with-staff-count.interface.js';
import { ServiceCatalogFacade } from '../../../services/catalog/service-catalog.facade.js';
import { MULTI_SERVICE_MAX_ITEMS } from '../../../services/constants/multi-service.constants.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { russianPlural } from '../../../../shared/i18n/russian-plural.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { TOOL_PAGE_SIZE } from '../../constants/tool-limits.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { periodText, timeText } from '../../../../shared/time/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { moneyText } from '../../format/money-text.js';
import { pageText } from '../../format/page-text.js';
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
import { shortWeekdayDayText } from './day-words.js';
import { SlotWindow } from './interfaces/slot-window.interface.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { AiSection } from '../../enums/ai-section.enum.js';
import { sectionPermissions } from '../../utils/tool-access.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';

const timeInput = z
  .string()
  .regex(regularExpressions.time, 'Время в формате ЧЧ:ММ');

const input = z.object({
  location_id: locationIdInput,
  service_ids: z
    .array(z.uuid())
    .min(1)
    .max(MULTI_SERVICE_MAX_ITEMS)
    .describe(
      'Services of one visit in the order they go, one after another (service_id from list_services). A group class goes alone.',
    ),
  staff_id: z
    .uuid()
    .optional()
    .describe('Only this staff member or resource. Default: anyone free.'),
  date: dayInput
    .optional()
    .describe(
      'First day, YYYY-MM-DD in the location time zone. Default: today.',
    ),
  days: z
    .number()
    .int()
    .min(1)
    .max(7)
    .default(1)
    .describe('How many days from date, 1-7. Default 1.'),
  time_from: timeInput
    .optional()
    .describe('Starts not earlier than HH:mm: 17:00 for the evening.'),
  time_to: timeInput
    .optional()
    .describe('Starts not later than HH:mm: 12:00 for the morning.'),
  page: pageInput,
});

type Input = z.infer<typeof input>;

/**
 * Free start times for services in a row with the staff member and the price the booking would get, as the manual
 * booking dialog shows them; for a group class, its sessions with free seats.
 */
@Injectable()
export class FindFreeSlotsTool implements AssistantTool<Input> {
  readonly name = 'find_free_slots';
  readonly description =
    'Free start times in one location for one or several services in a row: each line has the time, the staff member who would take it and the total price with surcharges and promotions, 20 per page. Ends with start_at, staff_id, service_id and total: keep them as they are for a booking. For a group class: its sessions with free seats and group_session_id.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = sectionPermissions(AiSection.BOOKINGS);

  constructor(
    private readonly catalog: ServiceCatalogFacade,
    private readonly calendarView: CalendarViewFacade,
    private readonly bookings: BookingsFacade,
    private readonly access: BookingAccessService,
    private readonly groupSessions: GroupSessionsFacade,
    private readonly links: CabinetLinks,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location) return locationRequired();
    const services = await Promise.all(
      input.service_ids.map((id) =>
        this.catalog.findServiceById(location.id, id),
      ),
    );
    const group = services.find(
      (service) => service.kind === ServiceKind.GROUP,
    );
    if (group && services.length > 1)
      return toolError(
        'Групповое занятие ищите отдельно: передайте один service_id занятия.',
        'INVALID_INPUT',
      );
    const from =
      input.date ?? TimeUtils.zonedDateStr(ctx.now, location.timezone);
    const window: SlotWindow = {
      location,
      from,
      to: TimeUtils.addDaysStr(from, input.days - 1),
      ownStaffId: await this.access.readStaffId(ctx.user, location.id),
    };
    const head = `Свободное время: ${services.map((service) => service.title).join(', ')}. ${location.name}, ${periodText(window.from, TimeUtils.addDaysStr(window.to, 1), location.timezone, ctx.now)}.`;
    const lines = group
      ? await this.sessionLines(group, input, window, ctx)
      : await this.slotLines(input, window, ctx);
    return toolText([
      head,
      window.ownStaffId && 'Только ваше время: у вас доступ к своим записям.',
      ...lines,
      this.links.check(this.links.calendar(location.id, window.from)),
    ]);
  }

  /** Starts of the manual booking dialog, each priced as POST pricing prices it for the same request. */
  private async slotLines(
    input: Input,
    { location, from, to, ownStaffId }: SlotWindow,
    ctx: ToolRunContext,
  ): Promise<string[]> {
    const days = await this.calendarView.getManualAvailableSlots(
      location.id,
      validateDto(ManualAvailableSlotsRequestDto, {
        serviceIds: input.service_ids,
        staffId: input.staff_id,
        from,
        to,
      }),
      ownStaffId,
    );
    const starts = days
      .flatMap((day) => day.slots.map((slot) => `${day.date}T${slot.time}`))
      .filter(
        (start) =>
          TimeUtils.localToUtc(`${start}:00`, location.timezone) > ctx.now &&
          inHours(start.split('T')[1], input),
      );
    if (!starts.length)
      return [
        'Свободного времени нет. Попробуйте другие дни (date, days до 7), другие часы или другого сотрудника.',
      ];
    const offset = (input.page - 1) * TOOL_PAGE_SIZE;
    const page = starts.slice(offset, offset + TOOL_PAGE_SIZE);
    // As POST public/locations/:id/pricing: a person who may book gets the booking dialog price.
    const cabinet =
      hasPermission(ctx.user, Write(Claim.BOOKING), location.id) ||
      hasPermission(ctx.user, Write(Claim.BOOKING_OWN), location.id);
    const access = {
      cabinet,
      ownStaffId: cabinet
        ? await this.access.createStaffId(ctx.user, location.id)
        : undefined,
    };
    const priced = await Promise.all(
      page.map((start) =>
        this.bookings.previewPrice(
          location.id,
          validateDto(BookingPricingRequestDto, {
            serviceIds: input.service_ids,
            staffId: input.staff_id,
            startAt: `${start}:00`,
          }),
          access,
        ),
      ),
    );
    const several = input.service_ids.length > 1;
    return [
      ...page.map((start, index) => {
        const pricing = priced[index];
        const lines = pricing.items.filter(
          (line) => line.type === OrderItemType.SERVICE,
        );
        const staffIds = lines.map((line) => line.staffId ?? '');
        const staffNames = [
          ...new Set(
            lines.flatMap((line) => (line.staffName ? [line.staffName] : [])),
          ),
        ];
        const [day, time] = start.split('T');
        const total = moneyText(pricing.serviceTotal, location.currency);
        const tail = idTail({
          start_at: start,
          ...(several
            ? {
                staff_ids: staffIds.join(','),
                service_ids: input.service_ids.join(','),
              }
            : { staff_id: staffIds[0], service_id: input.service_ids[0] }),
          total: MoneyUtils.format(pricing.serviceTotal),
        });
        return `${shortWeekdayDayText(day, location.timezone, ctx.now)} ${time} - ${staffNames.join(', ') || 'сотрудник по правилу филиала'}, ${total} ${tail}`;
      }),
      pageText(input.page, page.length, starts.length),
    ];
  }

  /** Scheduled sessions of the class from now on, with the seats a booking may take. */
  private async sessionLines(
    service: ServiceWithStaffCount,
    input: Input,
    { location, from, to, ownStaffId }: SlotWindow,
    ctx: ToolRunContext,
  ): Promise<string[]> {
    const { timezone } = location;
    const listed = await this.groupSessions.listForStaff({
      locationId: location.id,
      startAt: TimeUtils.zonedDateStart(from, timezone),
      endAt: TimeUtils.zonedDateStart(TimeUtils.addDaysStr(to, 1), timezone),
      serviceId: service.id,
      staffId: ownStaffId ?? input.staff_id,
    });
    const sessions = listed.filter(
      (session) =>
        session.startAt > ctx.now &&
        inHours(timeText(session.startAt, timezone), input),
    );
    if (!sessions.length)
      return [
        'Занятий в эти дни нет. Попробуйте другие дни (date, days до 7) или часы.',
      ];
    const offset = (input.page - 1) * TOOL_PAGE_SIZE;
    const page = sessions.slice(offset, offset + TOOL_PAGE_SIZE);
    const seatsOf = await this.bookings.sessionSeats(page, ctx.now);
    return [
      ...page.map((session) => {
        const seats = seatsText(session.seats, seatsOf.get(session.id)!);
        const day = TimeUtils.zonedDateStr(session.startAt, timezone);
        const time = timeText(session.startAt, timezone);
        return `${shortWeekdayDayText(day, timezone, ctx.now)} ${time}-${timeText(session.endAt, timezone)}, ведёт ${session.staffName}: ${seats}. ${idTail({ group_session_id: session.id })}`;
      }),
      pageText(input.page, page.length, sessions.length),
    ];
  }
}

function seatsText(
  all: number,
  { seatsLeft, heldForWaitlist }: SessionSeats,
): string {
  if (seatsLeft)
    return `свободно ${seatsLeft} из ${all} ${russianPlural(all, 'места', 'мест', 'мест')}`;
  return heldForWaitlist
    ? 'мест нет: свободные ждут людей из листа ожидания'
    : `мест нет, все ${all} заняты`;
}

/** HH:mm strings compare as times. */
const inHours = (
  time: string,
  { time_from: from, time_to: to }: Pick<Input, 'time_from' | 'time_to'>,
) => (!from || time >= from) && (!to || time <= to);
