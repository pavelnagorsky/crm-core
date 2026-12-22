import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { DeleteCalendarEventDto } from '../../../calendar/dto/delete-calendar-event.dto.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { calendarDayText } from '../../format/date-text.js';
import { dayInput, locationIdInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { actionPermissions } from '../../utils/tool-access.js';
import { closedTimeText, spansDays } from '../../format/closed-time-text.js';
import { ClosedTime } from '../../services/closed-time.service.js';

const input = z.object({
  location_id: locationIdInput,
  block_id: z
    .uuid()
    .describe('block_id from get_day or block_time, at the end of the line.'),
  date: dayInput.describe(
    'The day to open, date from the same line. A repeating block opens on this day only.',
  ),
});

type Input = z.infer<typeof input>;

/**
 * DELETE locations/:id/calendar/:id for closed time of one staff member on one day: a single block is deleted, a
 * repeating one loses only this day, as «Только этот день» in the editor. A block of the whole location stays.
 */
@Injectable()
export class UnblockTimeTool implements AssistantTool<Input> {
  readonly name = 'unblock_time';
  readonly description =
    'Open closed time of one staff member on one day: block_id and date from get_day or block_time. A repeating block opens on this day only. A block of the whole location or one over several days is opened in the cabinet. Ask the person before calling.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.CALENDAR_BLOCKS);

  constructor(
    private readonly calendar: CalendarFacade,
    private readonly closedTime: ClosedTime,
    private readonly links: CabinetLinks,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const event = await this.calendar.findInLocation(
      location.id,
      input.block_id,
    );
    if (!event.staffId)
      return toolError(
        'Это время закрыто для всего филиала. Открыть его можно в календаре кабинета Klendo.',
        'BLOCK_OF_LOCATION',
      );
    const day = calendarDayText(input.date, location.timezone, ctx.now);
    const closed = (
      await this.closedTime.ofStaffDay(location, event.staffId, input.date)
    ).find(({ block }) => block.entityId === event.id);
    if (!closed)
      return toolError(
        `${day} это время не закрыто. Закрытое время по дням - в get_day.`,
        'BLOCK_NOT_ON_DAY',
      );
    if (spansDays(closed))
      return toolError(
        `Это время закрыто на несколько дней: ${closedTimeText(closed, location.timezone, ctx.now)}. Открыть его можно в календаре кабинета Klendo.`,
        'BLOCK_SPANS_DAYS',
      );
    const occurrence = closed.block;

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
}
