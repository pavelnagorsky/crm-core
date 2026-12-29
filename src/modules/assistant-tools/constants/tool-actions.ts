import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { AiAction } from '../enums/ai-action.enum.js';
import { ToolAction } from '../interfaces/tool-action.interface.js';

/**
 * The one table of what an AI agent of a WRITE connection changes, in the order of the consent screen. Write tools take
 * their permissions from it (`actionPermissions`), get_context lists what the person may change and the consent screen
 * promises exactly that.
 */
export const TOOL_ACTIONS: readonly ToolAction[] = [
  {
    action: AiAction.BOOKINGS,
    title: 'создать, перенести, подтвердить и отменить запись, отметить неявку',
    tools: [
      'create_booking',
      'move_booking',
      'confirm_booking',
      'cancel_booking',
      'mark_no_show',
    ],
    full: [Write(Claim.BOOKING)],
    own: [Write(Claim.BOOKING_OWN)],
  },
  {
    action: AiAction.CALENDAR_BLOCKS,
    title: 'закрыть и открыть время сотрудника',
    tools: ['block_time', 'unblock_time'],
    full: [Write(Claim.CALENDAR_BLOCKS)],
    own: [Write(Claim.CALENDAR_BLOCKS_OWN)],
  },
  {
    action: AiAction.REVIEWS,
    title: 'ответить на отзыв',
    tools: ['reply_to_review'],
    full: [Write(Claim.REVIEW)],
  },
  {
    action: AiAction.CLIENT_NOTES,
    title: 'дописать заметку о клиенте',
    tools: ['add_client_note'],
    full: [Write(Claim.CLIENT)],
  },
];
