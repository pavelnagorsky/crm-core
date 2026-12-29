import { Injectable } from '@nestjs/common';
import { CalendarEventRepeatType, Location } from '@prisma/client';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { CalendarViewFacade } from '../../../calendar/api/calendar-view.facade.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { CalendarBlockAccessService } from '../../../calendar/services/events/calendar-block-access.service.js';
import { BlockConflictsRequestDto } from '../../../calendar/dto/block-conflicts-request.dto.js';
import { CreateCalendarEventDto } from '../../../calendar/dto/create-calendar-event.dto.js';
import { BlockConflicts } from '../../../calendar/interfaces/block-conflicts.interface.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import {
  calendarDayText,
  weekdayDayText,
  timeText,
} from '../../../../shared/time/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { locationIdInput, startAtInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolPreviewResult } from '../../interfaces/tool-preview.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import {
  locationRequired,
  toolRefusal,
  toolText,
} from '../../utils/tool-result.js';
import { actionPermissions } from '../../utils/tool-access.js';
import { closedTimeLine, spansDays } from '../../format/closed-time-text.js';
import { ClosedTime } from '../../services/closed-time.service.js';
import { cardWhen } from './booking-action-support.js';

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
      .describe(
        'Leave it out unless the person named a reason. Shown on the calendar: «Обед», «Учёба».',
      ),
    bookings_inside: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(
        'How many bookings inside the person agreed to leave where they are: the number from the refusal.',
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

/** What the action works with, or why there is nothing to do. */
type Checked =
  | { refusal: ToolResult }
  | {
      location: Location;
      member: { id: string; name: string };
      day: string;
      startTime: string;
      endTime: string;
      when: string;
      block: {
        startDateTime: string;
        endDateTime: string;
        staffIds: string[];
        repeatType: CalendarEventRepeatType;
      };
      inside: number;
    };

/**
 * POST locations/:id/calendar for one staff member, once: the editor's conflict check first, and the same block
 * already there is the answer instead of a second one.
 */
@Injectable()
export class BlockTimeTool implements AssistantTool<Input> {
  readonly name = 'block_time';
  readonly description =
    'Close time of one staff member on one day so nobody books it: a break, training, a day off part. Up to the end of the day is end_at at 23:59. A time with bookings inside is not closed until the person agrees and bookings_inside says how many; the bookings then stay. The same block already there is returned, not doubled.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.CALENDAR_BLOCKS);

  constructor(
    private readonly calendar: CalendarFacade,
    private readonly calendarView: CalendarViewFacade,
    private readonly closedTime: ClosedTime,
    private readonly access: CalendarBlockAccessService,
    private readonly links: CabinetLinks,
  ) {}

  async preview(input: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked;
    const { location, member, day, startTime, endTime, inside } = checked;
    return {
      preview: {
        titles: {
          ask: 'Закрыть время?',
          done: 'Время закрыто',
          notDone: 'Время не закрыто',
        },
        subject: member.name,
        when: cardWhen(
          weekdayDayText(day, location.timezone, ctx.now),
          startTime,
          endTime,
        ),
        changes: [],
        lines: [
          ...(input.reason ? [`Причина: ${input.reason}`] : []),
          inside > 0
            ? `Внутри останутся записи: ${inside}. Перенесите или отмените их отдельно.`
            : 'Записаться на это время будет нельзя.',
        ],
        quote: null,
        place: location.name,
        notice: null,
        confirm: [{ label: 'Закрыть время', danger: false }],
        drop: 'Не закрывать',
        other: null,
      },
      // A visit booked after the card was shown stops the press.
      pinned: { bookings_inside: inside },
    };
  }

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked.refusal;
    const { location, day, when, block, inside } = checked;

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

  private async check(input: Input, ctx: ToolRunContext): Promise<Checked> {
    const location = ctx.location;
    if (!location) return { refusal: locationRequired() };
    const member = await this.closedTime.member(location, input.staff_id);
    if (!member)
      return {
        refusal: toolRefusal(
          'Такого сотрудника нет в филиале.',
          'STAFF_NOT_FOUND',
          'Возьмите staff_id из list_staff.',
        ),
      };
    if (!(await this.access.mayCreate(ctx.user, location.id, [member.id])))
      return {
        refusal: toolRefusal(
          'Закрыть можно только своё время.',
          'BLOCK_NOT_OWN',
        ),
      };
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
      return {
        refusal: toolText(
          [
            `Это время уже закрыто: ${when}.`,
            closedTimeLine(same, day, location.timezone, ctx.now),
            this.links.check(this.links.calendar(location.id, day)),
          ],
          { targetId: same.block.entityId ?? undefined },
        ),
      };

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
    if (inside > input.bookings_inside)
      return {
        refusal: toolRefusal(
          `${when}: в это время есть записи (${inside}).`,
          'BLOCK_HAS_BOOKINGS',
          `${this.visits(conflicts, location)} Если всё равно закрыть, повторите с bookings_inside=${inside}: записи останутся на месте, перенести или отменить их нужно отдельно.`,
        ),
      };
    return { location, member, day, startTime, endTime, when, block, inside };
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
