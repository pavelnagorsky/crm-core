import { Injectable } from '@nestjs/common';
import { CalendarEventRepeatType, Location } from '@prisma/client';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { CalendarViewFacade } from '../../../calendar/api/calendar-view.facade.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { BlockConflictsRequestDto } from '../../../calendar/dto/block-conflicts-request.dto.js';
import { CreateCalendarEventDto } from '../../../calendar/dto/create-calendar-event.dto.js';
import { BlockConflicts } from '../../../calendar/interfaces/block-conflicts.interface.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { calendarDayText, timeText } from '../../format/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { locationIdInput, startAtInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { actionPermissions } from '../../utils/tool-access.js';
import { closedTimeLine, spansDays } from '../../format/closed-time-text.js';
import { ClosedTime } from '../../services/closed-time.service.js';

const input = z
  .object({
    location_id: locationIdInput,
    staff_id: z
      .uuid()
      .describe('Whose time: staff_id from list_staff or get_day.'),
    start_at: startAtInput.describe(
      'Start of the closed time, YYYY-MM-DDTHH:mm in the location time zone.',
    ),
    end_at: startAtInput.describe(
      'End of the closed time on the same day, YYYY-MM-DDTHH:mm.',
    ),
    reason: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe('Shown on the calendar: «Обед», «Учёба».'),
    keep_bookings: z
      .boolean()
      .default(false)
      .describe(
        'Close the time even with bookings inside: they stay where they are. Only after the person agreed.',
      ),
  })
  .refine(
    (value) => value.end_at.split('T')[0] === value.start_at.split('T')[0],
    {
      path: ['end_at'],
      message: 'Конец - в тот же день',
    },
  )
  .refine((value) => value.end_at > value.start_at, {
    path: ['end_at'],
    message: 'Конец позже начала',
  });

type Input = z.infer<typeof input>;

/** How many visits inside the block the refusal names. */
const NAMED_VISITS = 5;

/**
 * POST locations/:id/calendar for one staff member, once: the editor's conflict check first, and the same block
 * already there is the answer instead of a second one.
 */
@Injectable()
export class BlockTimeTool implements AssistantTool<Input> {
  readonly name = 'block_time';
  readonly description =
    'Close time of one staff member on one day so nobody books it: a break, training, a day off part. Up to the end of the day is end_at at 23:59. A time with bookings inside is not closed unless keep_bookings=true; the bookings then stay. The same block already there is returned, not doubled. Ask the person before calling.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.CALENDAR_BLOCKS);

  constructor(
    private readonly calendar: CalendarFacade,
    private readonly calendarView: CalendarViewFacade,
    private readonly closedTime: ClosedTime,
    private readonly links: CabinetLinks,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const member = await this.closedTime.member(location, input.staff_id);
    if (!member)
      return toolError(
        'Такого сотрудника нет в филиале. Возьмите staff_id из list_staff.',
        'STAFF_NOT_FOUND',
      );
    const [day, startTime] = input.start_at.split('T');
    const endTime = input.end_at.split('T')[1];
    const when = `${member.name}, ${calendarDayText(day, location.timezone, ctx.now)}, ${startTime}-${endTime}`;

    const same = (
      await this.closedTime.ofStaffDay(location, member.id, day)
    ).find(
      (closed) =>
        !spansDays(closed) &&
        closed.block.startTime === startTime &&
        closed.block.endTime === endTime,
    );
    if (same)
      return toolText(
        [
          `Это время уже закрыто: ${when}.`,
          closedTimeLine(same, day, location.timezone, ctx.now),
          this.links.check(this.links.calendar(location.id, day)),
        ],
        { targetId: same.block.entityId ?? undefined },
      );

    const block = {
      startDateTime: `${input.start_at}:00`,
      endDateTime: `${input.end_at}:00`,
      staffIds: [member.id],
      repeatType: CalendarEventRepeatType.NONE,
    };
    const conflicts = await this.calendarView.blockConflicts(
      location.id,
      validateDto(BlockConflictsRequestDto, block),
    );
    const inside = conflicts.total + conflicts.sessionTotal;
    if (inside > 0 && !input.keep_bookings)
      return toolError(
        `${when}: в это время есть записи. Время не закрыто. ${this.visits(conflicts, location)} Если всё равно закрыть, повторите с keep_bookings=true: записи останутся на месте, перенести или отменить их нужно отдельно.`,
        'BLOCK_HAS_BOOKINGS',
      );

    const [event] = await this.calendar.create(
      location.id,
      validateDto(CreateCalendarEventDto, { ...block, reason: input.reason }),
      auditActorFromToken(ctx.user, location.id),
    );
    return toolText(
      [
        `Время закрыто: ${when}${input.reason ? `, «${input.reason}»` : ''}. ${idTail({ block_id: event.id, date: day })}`,
        inside > 0 &&
          `Внутри остались записи: ${inside}. Перенесите или отмените их отдельно.`,
        this.links.check(this.links.calendar(location.id, day)),
      ],
      { targetId: event.id },
    );
  }

  /** «Записи внутри: 14:00 Анна Ковалёва [booking_id=...]; ...» and the classes. */
  private visits(conflicts: BlockConflicts, location: Location): string {
    const visits = conflicts.items
      .slice(0, NAMED_VISITS)
      .map(
        (visit) =>
          `${timeText(visit.startAt, location.timezone)} ${visit.clientName || 'клиент без имени'} ${idTail({ booking_id: visit.bookingId })}`,
      );
    const more = conflicts.total - visits.length;
    return [
      visits.length &&
        `Записи внутри: ${visits.join('; ')}${more > 0 ? ` и ещё ${more}` : ''}.`,
      conflicts.sessionTotal > 0 &&
        `Групповых занятий внутри: ${conflicts.sessionTotal}.`,
    ]
      .filter(Boolean)
      .join(' ');
  }
}
