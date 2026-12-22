import { CalendarEventItemDto } from '../../../calendar/dto/calendar-event-item.dto.js';
import { idTail } from '../../format/id-tail.js';

/** «14:00-15:00 «Обед», повторяется [block_id=... date=2026-12-22]»: closed time as unblock_time takes it. */
export function blockLine(block: CalendarEventItemDto): string {
  const title = block.title ? ` «${block.title}»` : '';
  const repeat = block.repeating ? ', повторяется' : '';
  return `${block.startTime}-${block.endTime}${title}${repeat} ${idTail({ block_id: block.entityId, date: block.date })}`;
}
