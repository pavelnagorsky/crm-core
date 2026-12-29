import { DynamicModule, ForwardReference, Type } from '@nestjs/common';
import { BookingsModule } from '../../../bookings/bookings.module.js';
import { BrandModule } from '../../../brand/brand.module.js';
import { CalendarApiModule } from '../../../calendar/api/calendar-api.module.js';
import { CalendarModule } from '../../../calendar/calendar.module.js';
import { ClientFinderModule } from '../../../clients/finder/client-finder.module.js';
import { GroupSessionsModule } from '../../../group-sessions/group-sessions.module.js';
import { OccupancyModule } from '../../../occupancy/occupancy.module.js';
import { OverviewModule } from '../../../overview/overview.module.js';
import { ServiceCatalogModule } from '../../../services/catalog/service-catalog.module.js';
import { StaffModule } from '../../../staff/staff.module.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { FindFreeSlotsTool } from './find-free-slots.tool.js';
import { GetContextTool } from './get-context.tool.js';
import { GetDayTool } from './get-day.tool.js';
import { ListBookingsTool } from './list-bookings.tool.js';
import { ListServicesTool } from './list-services.tool.js';
import { ListStaffTool } from './list-staff.tool.js';

/** Context, day, bookings, free time, services, staff: domain modules they read. */
export const OPERATIONS_TOOL_IMPORTS: (
  Type | DynamicModule | ForwardReference
)[] = [
  BrandModule,
  BookingsModule,
  CalendarApiModule,
  CalendarModule,
  ClientFinderModule,
  GroupSessionsModule,
  OccupancyModule,
  OverviewModule,
  ServiceCatalogModule,
  StaffModule,
];

/** Tool providers of this group. */
export const OPERATIONS_TOOLS: Type<AssistantTool>[] = [
  GetContextTool,
  GetDayTool,
  ListBookingsTool,
  ListServicesTool,
  ListStaffTool,
  FindFreeSlotsTool,
];
