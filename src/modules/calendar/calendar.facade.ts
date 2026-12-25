import { Injectable } from '@nestjs/common';
import { CalendarEvent, Prisma } from '@prisma/client';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { AvailableSlotsDayDto } from './dto/available-slots-day.dto.js';
import { AvailableSlotsRequestDto } from './dto/available-slots-request.dto.js';
import { CreateCalendarEventDto } from './dto/create-calendar-event.dto.js';
import { DeleteCalendarEventDto } from './dto/delete-calendar-event.dto.js';
import { GetCalendarRequestDto } from './dto/get-calendar-request.dto.js';
import { GetCalendarResponseDto } from './dto/get-calendar-response.dto.js';
import { ManualAvailableSlotsRequestDto } from './dto/manual-available-slots-request.dto.js';
import { MoveCalendarEventDto } from './dto/move-calendar-event.dto.js';
import { SlotCheckRequestDto } from './dto/slot-check-request.dto.js';
import { SlotCheckResult } from './interfaces/slot-check-result.interface.js';
import { UpdateCalendarEventDto } from './dto/update-calendar-event.dto.js';
import { CalendarFeed } from './interfaces/calendar-feed.interface.js';
import { LinePlacement } from './interfaces/line-placement.interface.js';
import { LineTiming } from './interfaces/line-timing.interface.js';
import { CalendarRescheduleItem } from './interfaces/calendar-reschedule-item.interface.js';
import { CalendarSlotOffers } from './interfaces/calendar-slot-offers.interface.js';
import { PublicSlotRange } from './interfaces/public-slot-range.interface.js';
import { StaffTimeConflict } from './interfaces/staff-time-conflict.interface.js';
import { StaffTimeItem } from './interfaces/staff-time-item.interface.js';
import { SlotCheckItem } from './interfaces/slot-check-item.interface.js';
import { CalendarAvailabilityService } from './services/availability/calendar-availability.service.js';
import { CalendarEventService } from './services/events/calendar-event.service.js';
import { BlockIntervalService } from './services/events/block-interval.service.js';
import { BlockConflictsRequestDto } from './dto/block-conflicts-request.dto.js';
import { BlockInterval } from './interfaces/block-interval.interface.js';
import { CalendarViewBuilderService } from './services/view/calendar-view-builder.service.js';
import { WorkingTimeService } from './services/availability/working-time.service.js';
import { WorkingIntervals } from './interfaces/working-intervals.interface.js';

@Injectable()
export class CalendarFacade {
  constructor(
    private readonly events: CalendarEventService,
    private readonly availability: CalendarAvailabilityService,
    private readonly viewBuilder: CalendarViewBuilderService,
    private readonly workingTime: WorkingTimeService,
    private readonly blockIntervals: BlockIntervalService,
  ) {}

  /** The time a block would take, unrolled (a repeat for 90 days), before it is saved. */
  expandBlockIntervals(
    locationId: string,
    dto: BlockConflictsRequestDto,
  ): Promise<BlockInterval[]> {
    return this.blockIntervals.expand(locationId, dto);
  }

  create(
    locationId: string,
    dto: CreateCalendarEventDto,
    actor: AuditActor,
  ): Promise<CalendarEvent[]> {
    return this.events.create(locationId, dto, actor);
  }

  update(
    locationId: string,
    eventId: string,
    dto: UpdateCalendarEventDto,
    actor: AuditActor,
  ): Promise<CalendarEvent> {
    return this.events.update(locationId, eventId, dto, actor);
  }

  delete(
    locationId: string,
    eventId: string,
    dto: DeleteCalendarEventDto,
    actor: AuditActor,
  ): Promise<void> {
    return this.events.delete(locationId, eventId, dto, actor);
  }

  findInLocation(locationId: string, eventId: string): Promise<CalendarEvent> {
    return this.events.findInLocation(locationId, eventId);
  }

  moveOccurrence(
    locationId: string,
    eventId: string,
    dto: MoveCalendarEventDto,
    actor: AuditActor,
  ): Promise<CalendarEvent> {
    return this.events.moveOccurrence(locationId, eventId, dto, actor);
  }

  getCalendar(
    locationId: string,
    dto: GetCalendarRequestDto,
    feed: CalendarFeed,
  ): Promise<GetCalendarResponseDto> {
    return this.viewBuilder.getCalendar(locationId, dto, feed);
  }

  /** Shift intervals after recurring and one-time blocks have been removed. */
  workingIntervals(
    locationId: string,
    from: string,
    to: string,
    staffIds?: readonly string[],
  ): Promise<WorkingIntervals> {
    return this.workingTime.list(locationId, from, to, staffIds);
  }

  /**
   * Public slots with the free candidate staff of each item; whoever prices the slots picks
   * the staff (the calendar knows no prices).
   */
  getPublicSlotOffers(
    locationId: string,
    dto: AvailableSlotsRequestDto,
    range: PublicSlotRange = {},
  ): Promise<CalendarSlotOffers> {
    return this.availability.getPublicSlotOffers(locationId, dto, range);
  }

  /** Dates of the advance-booking window with at least one public slot (no prices). */
  getPublicAvailableDays(
    locationId: string,
    dto: AvailableSlotsRequestDto,
  ): Promise<string[]> {
    return this.availability.getPublicAvailableDays(locationId, dto);
  }

  getRescheduleSlots(
    locationId: string,
    items: CalendarRescheduleItem[],
    from: string,
    to: string,
  ): Promise<AvailableSlotsDayDto[]> {
    return this.availability.getRescheduleSlots(locationId, items, from, to);
  }

  getManualAvailableSlots(
    locationId: string,
    dto: ManualAvailableSlotsRequestDto,
  ): Promise<AvailableSlotsDayDto[]> {
    return this.availability.getManualAvailableSlots(locationId, dto);
  }

  checkManualSlot(
    locationId: string,
    dto: SlotCheckRequestDto,
  ): Promise<SlotCheckResult> {
    return this.availability.checkManualSlot(locationId, dto);
  }

  getManualRescheduleSlots(
    locationId: string,
    items: CalendarRescheduleItem[],
    from: string,
    to: string,
    freedItemIds: readonly string[] = [],
  ): Promise<AvailableSlotsDayDto[]> {
    return this.availability.getManualRescheduleSlots(
      locationId,
      items,
      from,
      to,
      freedItemIds,
    );
  }

  /**
   * The candidates free for a line at `startAt` (the service in the shift, the buffer cut by
   * its end). With `tx`: read in the booking transaction, under the staff-day locks.
   */
  filterAvailableStaff<T extends { id: string }>(
    locationId: string,
    candidates: readonly T[],
    startAt: Date,
    timing: LineTiming,
    timezone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<T[]> {
    return this.availability.filterAvailableStaff(
      locationId,
      candidates,
      startAt,
      timing,
      timezone,
      tx,
    );
  }

  /** The end each line stores: the service, then the buffer cut by its staff member's shift. */
  lineEnds(
    locationId: string,
    lines: readonly LinePlacement[],
    timezone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Date[]> {
    return this.availability.lineEnds(locationId, lines, timezone, tx);
  }

  /**
   * The re-check under the staff-day slot locks (bookings, inside its write transaction; without `tx` - for a draft): the
   * first item whose time is taken by a shift end, another visit or a block, or null. Items
   * with an `id` (a move or restore) do not block themselves.
   */
  findUnavailableSlot<T extends SlotCheckItem>(
    locationId: string,
    items: readonly T[],
    timezone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<T | null> {
    return this.availability.findUnavailableSlot(
      locationId,
      items,
      timezone,
      tx,
    );
  }

  /** Group sessions whose staff member is busy with a visit, another session or a block. */
  staffTimeConflicts<T extends StaffTimeItem>(
    locationId: string,
    items: readonly T[],
    timezone: string,
    options?: {
      excludeSessionIds?: readonly string[];
      tx?: Prisma.TransactionClient;
    },
  ): Promise<StaffTimeConflict<T>[]> {
    return this.availability.staffTimeConflicts(
      locationId,
      items,
      timezone,
      options,
    );
  }
}
