import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read, Write } from '../../../access/utils/permission.js';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { BookingAccessService } from '../../../bookings/services/booking-access.service.js';
import { CalendarFacade } from '../../calendar.facade.js';
import { CalendarBlockAccessService } from '../../services/events/calendar-block-access.service.js';
import { AvailableSlotsDayDto } from '../../dto/available-slots-day.dto.js';
import { BlockConflictsRequestDto } from '../../dto/block-conflicts-request.dto.js';
import { BlockConflictsResponseDto } from '../../dto/block-conflicts-response.dto.js';
import { CalendarEventResponseDto } from '../../dto/calendar-event-response.dto.js';
import { CreateCalendarEventDto } from '../../dto/create-calendar-event.dto.js';
import { DeleteCalendarEventDto } from '../../dto/delete-calendar-event.dto.js';
import { GetCalendarRequestDto } from '../../dto/get-calendar-request.dto.js';
import { GetCalendarResponseDto } from '../../dto/get-calendar-response.dto.js';
import { ManualAvailableSlotsRequestDto } from '../../dto/manual-available-slots-request.dto.js';
import { MoveCalendarEventDto } from '../../dto/move-calendar-event.dto.js';
import { SlotCheckRequestDto } from '../../dto/slot-check-request.dto.js';
import { SlotCheckResponseDto } from '../../dto/slot-check-response.dto.js';
import { UpdateCalendarEventDto } from '../../dto/update-calendar-event.dto.js';
import { CalendarLoadResponseDto } from '../../dto/calendar-load-response.dto.js';
import { CalendarViewFacade } from '../calendar-view.facade.js';
import { OccupancyReadService } from '../../../occupancy/services/occupancy-read.service.js';
import { StaffScope } from '../../../staff/enums/staff-scope.enum.js';

@ApiTags('Calendar')
@Controller('locations/:locationId/calendar')
export class CalendarController {
  constructor(
    private readonly calendar: CalendarFacade,
    private readonly calendarView: CalendarViewFacade,
    private readonly access: BookingAccessService,
    private readonly blockAccess: CalendarBlockAccessService,
    private readonly occupancy: OccupancyReadService,
  ) {}

  // ─── Manual booking ──────────────────────────────────────────────────────────

  @ApiOperation({
    summary: 'List available slots for a manual booking',
    description:
      'For the owner and staff. Same free-time rules as the public list, without online-booking visibility, minimum notice or the advance window. Without serviceIds, serviceId, bundleId and bookingId: starts where staffId (or anyone who performs services) is free for one booking step (slotIntervalMinutes); staffAssignments are not allowed then.',
  })
  @ApiOkResponse({ type: ApiResponseArray(AvailableSlotsDayDto) })
  @ApiNotFoundResponse({ description: 'Location or service not found' })
  @ApiBadRequestResponse({ description: 'Date range is longer than 62 days' })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('available-slots')
  @Header('Cache-Control', 'no-store')
  async getManualAvailableSlots(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: ManualAvailableSlotsRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<AvailableSlotsDayDto[]>> {
    const days = await this.calendarView.getManualAvailableSlots(
      locationId,
      dto,
      await this.access.readStaffId(token, locationId),
    );
    return BaseResponseDto.success(days);
  }

  @ApiOperation({
    summary: 'Check a start time for a manual booking',
    description:
      'Whether a manual visit fits at a given start and why not: another booking, a block, no shift that day, or working hours. Same rules and selection parameters as manual available slots; without services only the start is checked, for one booking step.',
  })
  @ApiOkResponse({ type: ApiResponse(SlotCheckResponseDto) })
  @ApiNotFoundResponse({
    description: 'Location, service, bundle, or requested staff not found',
  })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('slot-check')
  @Header('Cache-Control', 'no-store')
  async checkManualSlot(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: SlotCheckRequestDto,
  ): Promise<BaseResponseDto<SlotCheckResponseDto>> {
    return BaseResponseDto.success(
      SlotCheckResponseDto.fromResult(
        await this.calendar.checkManualSlot(locationId, dto),
      ),
    );
  }

  // ─── Owner ───────────────────────────────────────────────────────────────────

  @ApiOperation({
    summary: 'Get the calendar',
    description:
      'Blocks, bookings and closed time of a date range in the business timezone. Recurring blocks are expanded onto each occurrence.',
  })
  @ApiOkResponse({ type: ApiResponse(GetCalendarResponseDto) })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get()
  async getCalendar(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: GetCalendarRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<GetCalendarResponseDto>> {
    const staffId = await this.access.readStaffId(token, locationId);
    const result = await this.calendarView.getCalendar(
      locationId,
      staffId ? { ...dto, staffIds: [staffId] } : dto,
      token.sub,
    );
    return BaseResponseDto.success(result);
  }

  @ApiOperation({
    summary: 'Get the calendar load',
    description:
      'Daily capacity and booking load after recurring blocks are removed. No-show visits do not count as busy time.',
  })
  @ApiOkResponse({ type: ApiResponse(CalendarLoadResponseDto) })
  @ApiBadRequestResponse({ description: 'Date range is longer than 62 days' })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get('load')
  @Header('Cache-Control', 'no-store')
  async getLoad(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: GetCalendarRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<CalendarLoadResponseDto>> {
    const ownStaffId = await this.access.readStaffId(token, locationId);
    const result = await this.occupancy.calendarLoad(
      locationId,
      dto.from,
      dto.to,
      ownStaffId ? [ownStaffId] : dto.staffIds,
      new Date(),
      hasPermission(token, Read(Claim.ANALYTICS_LOCATION), locationId, true),
      // The columns of the calendar: people and resources (docs/resources-rental-tech.md, 4).
      StaffScope.PERFORMERS,
    );
    return BaseResponseDto.success(CalendarLoadResponseDto.fromResult(result));
  }

  @ApiOperation({
    summary: 'List visits that conflict with a block',
    description:
      'Visits inside a block before it is saved. The block as the editor would save it. A repeat is checked 90 days from its start. Visits stay where they are: the editor warns about them. Up to 20 visits by start time; total counts them all. With calendar.blocks.own only: staffIds is the caller alone, otherwise 403.',
  })
  @ApiOkResponse({ type: ApiResponse(BlockConflictsResponseDto) })
  @Permissions([Write(Claim.CALENDAR_BLOCKS), Write(Claim.CALENDAR_BLOCKS_OWN)])
  @Get('block-conflicts')
  @Header('Cache-Control', 'no-store')
  async getBlockConflicts(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: BlockConflictsRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BlockConflictsResponseDto>> {
    await this.blockAccess.assertCreate(token, locationId, dto.staffIds);
    return BaseResponseDto.success(
      BlockConflictsResponseDto.fromConflicts(
        await this.calendarView.blockConflicts(locationId, dto),
      ),
    );
  }

  @ApiOperation({
    summary: 'Get a calendar block',
    description:
      'One block series for the editor. eventId is the series id, not an occurrence.',
  })
  @ApiOkResponse({ type: ApiResponse(CalendarEventResponseDto) })
  @ApiNotFoundResponse({ description: 'Calendar event not found' })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get(':eventId')
  async getEvent(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<CalendarEventResponseDto>> {
    const staffId = await this.access.readStaffId(token, locationId);
    const event = await this.calendar.findInLocation(locationId, eventId);
    if (staffId && event.staffId !== null && event.staffId !== staffId)
      throw new ForbiddenException('Access denied');
    return BaseResponseDto.success(
      CalendarEventResponseDto.fromEntity(event, token.sub),
    );
  }

  @ApiOperation({
    summary: 'Create a calendar block',
    description:
      'Pass staffIds to create one per staff member; omit for a business-wide block. With calendar.blocks.own only: staffIds is the caller alone, otherwise 403.',
  })
  @ApiCreatedResponse({ type: ApiResponseArray(CalendarEventResponseDto) })
  @Permissions([Write(Claim.CALENDAR_BLOCKS), Write(Claim.CALENDAR_BLOCKS_OWN)])
  @Post()
  async create(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: CreateCalendarEventDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<CalendarEventResponseDto[]>> {
    await this.blockAccess.assertCreate(tokenPayload, locationId, dto.staffIds);
    const events = await this.calendar.create(
      locationId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success(
      events.map((event) =>
        CalendarEventResponseDto.fromEntity(event, tokenPayload.sub),
      ),
    );
  }

  @ApiOperation({
    summary: 'Move a calendar block',
    description:
      'For a move on the grid. Only the interval changes; title, notes, reason, and repeat stay as stored. With calendar.blocks.own only: a block of the caller that they made themselves, otherwise 403.',
  })
  @ApiOkResponse({ type: ApiResponse(CalendarEventResponseDto) })
  @ApiNotFoundResponse({ description: 'Calendar event not found' })
  @Permissions([Write(Claim.CALENDAR_BLOCKS), Write(Claim.CALENDAR_BLOCKS_OWN)])
  @Put(':eventId/occurrence')
  async moveOccurrence(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: MoveCalendarEventDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<CalendarEventResponseDto>> {
    await this.blockAccess.assertChange(tokenPayload, locationId, eventId);
    const event = await this.calendar.moveOccurrence(
      locationId,
      eventId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success(
      CalendarEventResponseDto.fromEntity(event, tokenPayload.sub),
    );
  }

  @ApiOperation({
    summary: 'Update a calendar block',
    description:
      'Use thisOnly=true to update only a single occurrence of a repeating block. With calendar.blocks.own only: a block of the caller that they made themselves, otherwise 403. Such a caller cannot move it to another person or to the whole location.',
  })
  @ApiOkResponse({ type: ApiResponse(CalendarEventResponseDto) })
  @ApiNotFoundResponse({ description: 'Calendar event not found' })
  @Permissions([Write(Claim.CALENDAR_BLOCKS), Write(Claim.CALENDAR_BLOCKS_OWN)])
  @Put(':eventId')
  async update(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: UpdateCalendarEventDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<BaseResponseDto<CalendarEventResponseDto>> {
    await this.blockAccess.assertChange(
      tokenPayload,
      locationId,
      eventId,
      dto.staffId,
    );
    const event = await this.calendar.update(
      locationId,
      eventId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
    return BaseResponseDto.success(
      CalendarEventResponseDto.fromEntity(event, tokenPayload.sub),
    );
  }

  @ApiOperation({
    summary: 'Delete a calendar block',
    description:
      'Use thisOnly=true to cancel only a single occurrence of a repeating block. With calendar.blocks.own only: a block of the caller that they made themselves, otherwise 403.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Calendar event not found' })
  @Permissions([Write(Claim.CALENDAR_BLOCKS), Write(Claim.CALENDAR_BLOCKS_OWN)])
  @Delete(':eventId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() dto: DeleteCalendarEventDto,
    @TokenPayload() tokenPayload: TokenPayloadDto,
  ): Promise<void> {
    await this.blockAccess.assertChange(tokenPayload, locationId, eventId);
    await this.calendar.delete(
      locationId,
      eventId,
      dto,
      auditActorFromToken(tokenPayload, locationId),
    );
  }
}
