import { Injectable } from '@nestjs/common';
import { StaffKind, StaffStatus } from '@prisma/client';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read } from '../../../access/utils/permission.js';
import { StaffScope } from '../../../staff/enums/staff-scope.enum.js';
import { StaffWithAvatar } from '../../../staff/interfaces/staff-with-avatar.interface.js';
import { WorkShift } from '../../../staff/interfaces/work-shift.interface.js';
import { StaffAccessService } from '../../../staff/services/staff-access.service.js';
import { StaffScheduleService } from '../../../staff/services/staff-schedule.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { TOOL_PAGE_SIZE } from '../../constants/tool-limits.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { periodText } from '../../format/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { pageText } from '../../format/page-text.js';
import {
  dayInput,
  locationIdInput,
  pageInput,
} from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { minutesRangeText, shortWeekdayDayText } from './day-words.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { AiSection } from '../../enums/ai-section.enum.js';
import { sectionPermissions } from '../../utils/tool-sections.js';

const input = z.object({
  location_id: locationIdInput,
  from: dayInput
    .optional()
    .describe('First day of the shifts, YYYY-MM-DD. Default: today.'),
  days: z
    .number()
    .int()
    .min(1)
    .max(14)
    .default(7)
    .describe('How many days of shifts, 1-14. Default 7.'),
  staff_id: z.uuid().optional().describe('Only this staff member or resource.'),
  page: pageInput,
});

type Input = z.infer<typeof input>;

/** Active staff and resources with their shifts on the given days, as the staff list and the shift tab show them. */
@Injectable()
export class ListStaffTool implements AssistantTool<Input> {
  readonly name = 'list_staff';
  readonly description =
    'Active staff and resources (rooms, tables, devices) of one location with their working hours on each of the next days (default today and 6 more). Ends with staff_id. Free windows of a day are in get_day, free times for services in find_free_slots.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = sectionPermissions(AiSection.STAFF);

  constructor(
    private readonly staff: StaffService,
    private readonly schedule: StaffScheduleService,
    private readonly access: StaffAccessService,
    private readonly links: CabinetLinks,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const { id: locationId, timezone } = location;
    const from = input.from ?? TimeUtils.zonedDateStr(ctx.now, timezone);
    const to = TimeUtils.addDaysStr(from, input.days - 1);

    // As the staff card and its shifts tab: staff.own reads only one's own card.
    const permissions = [Read(Claim.STAFF), Read(Claim.STAFF_OWN)] as const;
    let onlyId: string | undefined;
    if (input.staff_id) {
      await this.access.assertStaff(
        ctx.user,
        locationId,
        input.staff_id,
        ...permissions,
      );
      onlyId = input.staff_id;
    } else {
      onlyId = await this.access.resolveStaffId(
        ctx.user,
        locationId,
        ...permissions,
      );
    }

    const all = await this.staff.listInLocation(
      locationId,
      StaffScope.PERFORMERS,
    );
    const active = all.filter(
      (member) =>
        member.status === StaffStatus.ACTIVE &&
        (!onlyId || member.id === onlyId),
    );
    const start = (input.page - 1) * TOOL_PAGE_SIZE;
    const page = active.slice(start, start + TOOL_PAGE_SIZE);
    const shifts = await this.schedule.effectiveShifts(locationId, from, to, {
      staffIds: page.map((member) => member.id),
    });

    const days = periodText(
      from,
      TimeUtils.addDaysStr(to, 1),
      timezone,
      ctx.now,
    );
    return toolText([
      `Сотрудники и ресурсы, ${location.name}. Смены на ${days}.`,
      active.length === 0
        ? onlyId
          ? 'Такого активного сотрудника нет.'
          : 'Активных сотрудников и ресурсов нет.'
        : null,
      ...page.map((member) =>
        this.line(member, shifts, from, to, timezone, ctx.now),
      ),
      active.length > 0 && pageText(input.page, page.length, active.length),
      this.links.check(this.links.staff(locationId)),
    ]);
  }

  private line(
    member: StaffWithAvatar,
    shifts: readonly WorkShift[],
    from: string,
    to: string,
    timezone: string,
    now: Date,
  ): string {
    const kind =
      member.kind === StaffKind.RESOURCE ? 'ресурс' : member.roleTitle;
    const own = shifts.filter((shift) => shift.staffId === member.id);
    const days = TimeUtils.enumerateDates(from, to).flatMap((day) => {
      const ranges = own
        .filter((shift) => shift.date === day)
        .map((shift) => minutesRangeText(shift.startMinute, shift.endMinute));
      return ranges.length
        ? [`${shortWeekdayDayText(day, timezone, now)} ${ranges.join(' и ')}`]
        : [];
    });
    const work = days.length
      ? `Работает: ${days.join('; ')}.`
      : 'В эти дни не работает.';
    return `${member.name}${kind ? ` (${kind})` : ''}. ${work} ${idTail({ staff_id: member.id })}`;
  }
}
