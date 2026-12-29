import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { resolveItemStaffAssignments } from '../rules/resolve-item-staff-assignments.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { lineStaffRequest } from '../rules/line-staff-request.js';
import { BookingOccupancyService } from '../../bookings/services/read/booking-occupancy.service.js';
import { BookingCalendarReadService } from '../../bookings/services/read/booking-calendar-read.service.js';
import { SessionStretch } from '../../group-sessions/interfaces/session-stretch.interface.js';
import { GroupSessionOccupancyService } from '../../group-sessions/services/read/group-session-occupancy.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { BookingCompositionService } from '../../bookings/services/booking-composition.service.js';
import { CalendarFacade } from '../calendar.facade.js';
import { BLOCK_CONFLICTS_MAX_ITEMS } from '../constants/block-conflicts.constants.js';
import { AvailableSlotsDayDto } from '../dto/available-slots-day.dto.js';
import { BlockConflictsRequestDto } from '../dto/block-conflicts-request.dto.js';
import { GetCalendarRequestDto } from '../dto/get-calendar-request.dto.js';
import { BlockConflicts } from '../interfaces/block-conflicts.interface.js';
import { CalendarSessionView } from '../interfaces/calendar-session-view.interface.js';
import { GetCalendarResponseDto } from '../dto/get-calendar-response.dto.js';
import { ManualAvailableSlotsRequestDto } from '../dto/manual-available-slots-request.dto.js';

@Injectable()
export class CalendarViewFacade {
  constructor(
    private readonly calendar: CalendarFacade,
    private readonly bookings: BookingCalendarReadService,
    private readonly locationService: LocationService,
    private readonly composition: BookingCompositionService,
    private readonly groupSessions: GroupSessionOccupancyService,
    private readonly occupancy: BookingOccupancyService,
  ) {}

  async getCalendar(
    locationId: string,
    dto: GetCalendarRequestDto,
    viewerUserId?: string,
  ): Promise<GetCalendarResponseDto> {
    const { timezone } = await this.locationService.getLocale(locationId);
    const windowStart = TimeUtils.localToUtc(`${dto.from}T00:00:00`, timezone);
    const windowEnd = TimeUtils.localToUtc(
      `${TimeUtils.addDaysStr(dto.to, 1)}T00:00:00`,
      timezone,
    );
    const staff = dto.staffIds?.length ? dto.staffIds : [null];
    const [bookings, sessions] = await Promise.all([
      this.bookings.listForCalendar(
        locationId,
        windowStart,
        windowEnd,
        dto.staffIds,
      ),
      this.sessions(
        locationId,
        staff.map((staffId) => ({
          staffId,
          startAt: windowStart,
          endAt: windowEnd,
        })),
      ),
    ]);
    return this.calendar.getCalendar(locationId, dto, {
      bookings,
      sessions,
      viewerUserId,
    });
  }

  /** Visits and group sessions that would end up inside a block before it is saved (C1). */
  async blockConflicts(
    locationId: string,
    dto: BlockConflictsRequestDto,
  ): Promise<BlockConflicts> {
    const intervals = await this.calendar.expandBlockIntervals(locationId, dto);
    const [visits, sessions] = await Promise.all([
      this.bookings.visitsOverlapping(locationId, intervals),
      this.sessions(locationId, intervals),
    ]);
    return {
      ...visits,
      sessions: sessions.slice(0, BLOCK_CONFLICTS_MAX_ITEMS),
      sessionTotal: sessions.length,
    };
  }

  private async sessions(
    locationId: string,
    stretches: readonly SessionStretch[],
  ): Promise<CalendarSessionView[]> {
    const sessions = await this.groupSessions.listScheduled(
      locationId,
      stretches,
    );
    const ids = sessions.map((session) => session.id);
    const [taken, waiting] = await Promise.all([
      this.occupancy.sessionSeats(ids),
      this.groupSessions.waiting(ids),
    ]);
    const now = new Date();
    return sessions.map((session) => ({
      ...session,
      seatsTaken: taken.get(session.id)?.seats ?? 0,
      waitlistCount:
        session.startAt > now ? (waiting.get(session.id)?.entries ?? 0) : 0,
    }));
  }

  async getManualAvailableSlots(
    locationId: string,
    dto: ManualAvailableSlotsRequestDto,
    participantStaffId?: string,
  ): Promise<AvailableSlotsDayDto[]> {
    if (dto.itemStaffAssignments?.length && !dto.bookingId) {
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (dto.itemStaffAssignments?.length && dto.staffAssignments?.length) {
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (
      !dto.bookingId &&
      (dto.addServiceIds?.length ||
        dto.removeItemIds?.length ||
        dto.itemDurations?.length)
    )
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
      );
    if (dto.bookingId) {
      const saved = await this.bookings.resolveForReschedule(
        locationId,
        dto.bookingId,
        participantStaffId,
      );
      // The services the edit window holds: added ones go where the edit would put them, and
      // lines with a new length move the ones after them.
      const composition =
        dto.addServiceIds?.length ||
        dto.removeItemIds?.length ||
        dto.itemDurations?.length
          ? await this.composition.plan(
              saved,
              this.addedItems(dto),
              dto.removeItemIds ?? [],
              (dto.itemDurations ?? []).map((entry) => ({
                itemId: entry.itemId,
                durationMinutes: entry.minutes,
              })),
            )
          : null;
      const booking = composition
        ? { ...saved, items: composition.items }
        : saved;
      const timings =
        composition?.timings ?? (await this.composition.timings(saved));
      const requested = lineStaffRequest(
        booking.items,
        dto.staffId,
        dto.staffAssignments,
        [],
        false,
      );
      const itemAssignments = resolveItemStaffAssignments(
        booking.items,
        dto.staffId,
        dto.itemStaffAssignments,
      );
      return this.calendar.getManualRescheduleSlots(
        locationId,
        booking.items.map((item, index) => ({
          ...item,
          staffId:
            itemAssignments.get(item.id) ?? requested[index] ?? item.staffId,
          timing: timings.get(item.id) ?? null,
        })),
        dto.from,
        dto.to,
        dto.removeItemIds ?? [],
      );
    }
    return this.calendar.getManualAvailableSlots(locationId, dto);
  }

  /**
   * The services the edit adds, with the lengths `durations` chose for them. A length for a
   * service the edit does not add, or named twice: 400 BOOKING_DURATION_INVALID.
   */
  private addedItems(
    dto: ManualAvailableSlotsRequestDto,
  ): { serviceId: string; durationMinutes?: number }[] {
    const added = new Set(dto.addServiceIds ?? []);
    const minutes = new Map<string, number>();
    for (const entry of dto.durations ?? []) {
      if (!added.has(entry.serviceId) || minutes.has(entry.serviceId))
        throw new AppException(
          ErrorCode.BOOKING_DURATION_INVALID,
          HttpStatus.BAD_REQUEST,
        );
      minutes.set(entry.serviceId, entry.minutes);
    }
    return (dto.addServiceIds ?? []).map((serviceId) => ({
      serviceId,
      durationMinutes: minutes.get(serviceId),
    }));
  }
}
