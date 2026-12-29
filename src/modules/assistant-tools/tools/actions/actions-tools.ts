import { DynamicModule, ForwardReference, Type } from '@nestjs/common';
import { I18nModule } from '../../../../shared/i18n/i18n.module.js';
import { BookingsModule } from '../../../bookings/bookings.module.js';
import { CalendarApiModule } from '../../../calendar/api/calendar-api.module.js';
import { CalendarModule } from '../../../calendar/calendar.module.js';
import { ClientNotificationsModule } from '../../../client-notifications/client-notifications.module.js';
import { ReviewsModule } from '../../../reviews/reviews.module.js';
import { StaffModule } from '../../../staff/staff.module.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ClientFinderModule } from '../../../clients/finder/client-finder.module.js';
import { ClientsModule } from '../../../clients/clients.module.js';
import { GroupSessionsModule } from '../../../group-sessions/group-sessions.module.js';
import { InsightsSectionsModule } from '../insights/insights-sections.module.js';
import { AddClientNoteTool } from './add-client-note.tool.js';
import { BlockTimeTool } from './block-time.tool.js';
import { BookingActionSupport } from './booking-action-support.js';
import { CancelBookingTool } from './cancel-booking.tool.js';
import { ConfirmBookingTool } from './confirm-booking.tool.js';
import { CreateBookingRefusals } from './create-booking-refusals.js';
import { CreateBookingTool } from './create-booking.tool.js';
import { FreeStarts } from './free-starts.js';
import { MarkNoShowTool } from './mark-no-show.tool.js';
import { MoveBookingTool } from './move-booking.tool.js';
import { ReplyToReviewTool } from './reply-to-review.tool.js';
import { UnblockTimeTool } from './unblock-time.tool.js';

/** Bookings, closed time and review replies: domain modules the actions write through. */
export const ACTIONS_TOOL_IMPORTS: (Type | DynamicModule | ForwardReference)[] =
  [
    BookingsModule,
    CalendarApiModule,
    CalendarModule,
    ClientFinderModule,
    ClientNotificationsModule,
    ClientsModule,
    GroupSessionsModule,
    I18nModule,
    InsightsSectionsModule,
    ReviewsModule,
    StaffModule,
  ];

/** Helpers the action tools share. */
export const ACTIONS_PROVIDERS: Type[] = [
  BookingActionSupport,
  CreateBookingRefusals,
  FreeStarts,
];

/** Tool providers of this group: WRITE connections only. */
export const ACTIONS_TOOLS: Type<AssistantTool>[] = [
  CreateBookingTool,
  MoveBookingTool,
  ConfirmBookingTool,
  CancelBookingTool,
  MarkNoShowTool,
  BlockTimeTool,
  UnblockTimeTool,
  ReplyToReviewTool,
  AddClientNoteTool,
];
