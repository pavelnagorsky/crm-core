import { Injectable } from '@nestjs/common';
import { Location } from '@prisma/client';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { CalendarBlockAccessService } from '../../../calendar/services/events/calendar-block-access.service.js';
import { DeleteCalendarEventDto } from '../../../calendar/dto/delete-calendar-event.dto.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import {
  calendarDayText,
  weekdayDayText,
} from '../../../../shared/time/date-text.js';
import { dayInput, locationIdInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ClosedTimeBlock } from '../../interfaces/closed-time-block.interface.js';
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
import { closedTimeText, spansDays } from '../../format/closed-time-text.js';
import { ClosedTime } from '../../services/closed-time.service.js';
import { cardWhen } from './booking-action-support.js';

const input = z.object({
  location_id: locationIdInput,
  block_id: z
    .uuid()
    .describe('block_id from get_day or block_time, at the end of the line.'),
  date: dayInput.describe(
    'The day to open, date from the same line. A repeating block opens on this day only.',
  ),
  time: z
    .string()
    .optional()
    .describe('HH:mm-HH:mm of the same line: a block changed since stays.'),
});

type Input = z.infer<typeof input>;

/** What the action works with, or why there is nothing to do. */
type Checked =
  | { refusal: ToolResult }
  | {
      location: Location;
      event: { id: string };
      day: string;
      occurrence: ClosedTimeBlock['block'];
    };

/**
 * DELETE locations/:id/calendar/:id for closed time of one staff member on one day: a single block is deleted, a
 * repeating one loses only this day, as «Только этот день» in the editor. A block of the whole location stays.
 */
@Injectable()
export class UnblockTimeTool implements AssistantTool<Input> {
  readonly name = 'unblock_time';
  readonly description =
    'Open closed time of one staff member on one day: block_id and date from get_day or block_time. A repeating block opens on this day only. A block of the whole location or one over several days is opened in the cabinet.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.CALENDAR_BLOCKS);

  constructor(
    private readonly calendar: CalendarFacade,
    private readonly closedTime: ClosedTime,
    private readonly access: CalendarBlockAccessService,
    private readonly links: CabinetLinks,
  ) {}

  async preview(input: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked;
    const { location, occurrence } = checked;
    return {
      preview: {
        titles: {
          ask: 'Открыть время?',
          done: 'Время открыто',
          notDone: 'Время не открыто',
        },
        subject: occurrence.staffName ?? null,
        when: cardWhen(
          weekdayDayText(input.date, location.timezone, ctx.now),
          occurrence.startTime,
          occurrence.endTime,
        ),
        changes: [],
        lines: occurrence.repeating
          ? ['Закрытие повторяется: откроется только этот день.']
          : [],
        quote: null,
        place: location.name,
        notice: null,
        confirm: [{ label: 'Открыть время', danger: false }],
        drop: 'Не открывать',
        other: null,
      },
      pinned: { time: timeOf(occurrence) },
    };
  }

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const checked = await this.check(input, ctx);
    if ('refusal' in checked) return checked.refusal;
    const { location, event, day, occurrence } = checked;
    await this.calendar.delete(
      location.id,
      event.id,
      validateDto(
        DeleteCalendarEventDto,
        occurrence.repeating
          ? { thisOnly: true, occurrenceDate: input.date }
          : { thisOnly: false },
      ),
      auditActorFromToken(ctx.user, location.id),
    );
    return toolText(
      [
        `Время открыто: ${occurrence.staffName ?? 'сотрудник'}, ${day}, ${occurrence.startTime}-${occurrence.endTime}.`,
        occurrence.repeating &&
          'Закрытие повторяется: открыт только этот день, в другие дни время закрыто, как было.',
        this.links.check(this.links.calendar(location.id, input.date)),
      ],
      { targetId: event.id },
    );
  }

  private async check(input: Input, ctx: ToolRunContext): Promise<Checked> {
    const location = ctx.location;
    if (!location) return { refusal: locationRequired() };
    const event = await this.calendar.findInLocation(
      location.id,
      input.block_id,
    );
    if (!(await this.access.mayChange(ctx.user, location.id, event)))
      return {
        refusal: toolRefusal(
          'Открыть можно только своё время, которое закрыто вами.',
          'BLOCK_NOT_OWN',
        ),
      };
    if (!event.staffId)
      return {
        refusal: toolRefusal(
          'Это время закрыто для всего филиала. Открыть его можно в календаре кабинета Klendo.',
          'BLOCK_OF_LOCATION',
        ),
      };
    const day = calendarDayText(input.date, location.timezone, ctx.now);
    const closed = (
      await this.closedTime.ofStaffDay(location, event.staffId, input.date)
    ).find(({ block }) => block.entityId === event.id);
    if (!closed)
      return {
        refusal: toolRefusal(
          `${day} это время уже открыто.`,
          'BLOCK_NOT_ON_DAY',
          'Закрытое время по дням - в get_day.',
        ),
      };
    if (spansDays(closed))
      return {
        refusal: toolRefusal(
          `Это время закрыто на несколько дней: ${closedTimeText(closed, location.timezone, ctx.now)}. Открыть его можно в календаре кабинета Klendo.`,
          'BLOCK_SPANS_DAYS',
        ),
      };
    if (input.time && input.time !== timeOf(closed.block))
      return {
        refusal: toolRefusal(
          `Закрытое время изменили, теперь оно ${timeOf(closed.block)}.`,
          'BLOCK_CHANGED',
        ),
      };
    return { location, event, day, occurrence: closed.block };
  }
}

const timeOf = ({ startTime, endTime }: ClosedTimeBlock['block']) =>
  `${startTime}-${endTime}`;
