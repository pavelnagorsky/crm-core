import { HttpStatus, Injectable } from '@nestjs/common';
import { BookingVisibility, Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { SlotEngine } from '../../calculators/slot-engine.js';
import {
  MANUAL_SLOT_RANGE_MAX_DAYS,
  PUBLIC_SLOT_PAGE_DAYS,
} from '../../constants/slot-limits.constants.js';
import { AvailableSlotsDayDto } from '../../dto/available-slots-day.dto.js';
import { AvailableSlotsRequestDto } from '../../dto/available-slots-request.dto.js';
import { ManualAvailableSlotsRequestDto } from '../../dto/manual-available-slots-request.dto.js';
import { SlotCheckRequestDto } from '../../dto/slot-check-request.dto.js';
import { SlotConflictReason } from '../../enums/slot-conflict-reason.enum.js';
import { AvailabilityWindow } from '../../interfaces/availability-window.interface.js';
import { CalendarRescheduleItem } from '../../interfaces/calendar-reschedule-item.interface.js';
import { CalendarSlotOffers } from '../../interfaces/calendar-slot-offers.interface.js';
import { CalendarSlotSelection } from '../../interfaces/calendar-slot-selection.interface.js';
import { PublicSlotRange } from '../../interfaces/public-slot-range.interface.js';
import { SlotCheckItem } from '../../interfaces/slot-check-item.interface.js';
import { SlotCheckResult } from '../../interfaces/slot-check-result.interface.js';
import { assignStaff } from '../../rules/assign-staff.js';
import { hasStaffOverlap } from '../../rules/has-staff-overlap.js';
import { AvailabilityLoader } from './availability-loader.service.js';
import { SlotSelectionService } from './slot-selection.service.js';

/**
 * Slot lists and checks. Each reads its range once through `AvailabilityLoader` and asks
 * `SlotEngine`; the rules differ only in the range, the earliest start and who may take an item.
 */
@Injectable()
export class CalendarAvailabilityService {
  constructor(
    private readonly staff: StaffService,
    private readonly locationService: LocationService,
    private readonly selections: SlotSelectionService,
    private readonly loader: AvailabilityLoader,
    private readonly engine: SlotEngine,
  ) {}

  /**
   * Public slots of a selection on one page of the advance-booking window, with the free
   * candidate staff of every item, after the minimum notice. Without `from`/`to` the page is
   * the first `PUBLIC_SLOT_PAGE_DAYS` days from today. Prices are not known here: the caller
   * ranks the candidates and prices the visit.
   */
  async getPublicSlotOffers(
    locationId: string,
    dto: AvailableSlotsRequestDto,
    range: PublicSlotRange = {},
  ): Promise<CalendarSlotOffers> {
    const { business, ...selection } = await this.publicSelection(
      locationId,
      dto,
    );
    const offers: CalendarSlotOffers = {
      items: selection.slotItems,
      executionMode: selection.executionMode,
      days: [],
    };
    if (selection.candidateStaff.length === 0) return offers;
    const clock = this.publicClock(business);
    const page = this.publicPage(range, clock.today, clock.windowEnd);
    if (!page) return offers;
    const window = await this.loadFor(
      locationId,
      business.timezone,
      selection,
      page,
    );
    offers.days = window.dates.flatMap((date) => {
      const starts = this.engine.starts(
        window,
        date,
        this.startRequest(
          selection,
          business.slotIntervalMinutes,
          clock.earliestMinute(date),
        ),
      );
      return starts.length
        ? [
            {
              date,
              slots: starts.map((start) => ({
                time: TimeUtils.minutesToHHmm(start.minute),
                freeStaffIds: start.freeStaffIds,
              })),
            },
          ]
        : [];
    });
    return offers;
  }

  /**
   * Dates of the whole advance-booking window with at least one public slot for the
   * selection. Light: no prices, and a day stops at its first free start.
   */
  async getPublicAvailableDays(
    locationId: string,
    dto: AvailableSlotsRequestDto,
  ): Promise<string[]> {
    const { business, ...selection } = await this.publicSelection(
      locationId,
      dto,
    );
    if (selection.candidateStaff.length === 0) return [];
    const clock = this.publicClock(business);
    if (clock.today > clock.windowEnd) return [];
    const window = await this.loadFor(
      locationId,
      business.timezone,
      selection,
      {
        from: clock.today,
        to: clock.windowEnd,
      },
    );
    return window.dates.filter(
      (date) =>
        this.engine.starts(
          window,
          date,
          this.startRequest(
            selection,
            business.slotIntervalMinutes,
            clock.earliestMinute(date),
          ),
          1,
        ).length > 0,
    );
  }

  /** Manual slots: the same free-time rules without visibility, notice or the window. */
  async getManualAvailableSlots(
    locationId: string,
    dto: ManualAvailableSlotsRequestDto,
  ): Promise<AvailableSlotsDayDto[]> {
    const { from, to } = this.manualSlotRange(dto.from, dto.to);
    const { business, ...selection } = await this.selections.resolve(
      locationId,
      dto,
      true,
    );
    if (selection.candidateStaff.length === 0) return [];
    const today = TimeUtils.zonedDateStr(new Date(), business.timezone);
    const first = from < today ? today : from;
    if (first > to) return [];
    const window = await this.loadFor(
      locationId,
      business.timezone,
      selection,
      {
        from: first,
        to,
      },
    );
    return this.slotDays(window.dates, (date) =>
      this.engine
        .starts(
          window,
          date,
          this.startRequest(selection, business.slotIntervalMinutes, 0),
        )
        .map((start) => start.minute),
    );
  }

  /**
   * Whether a manual visit fits at a given start under the manual-slot rules, and otherwise the
   * first obstacle. Services follow each other, or start together in a parallel bundle.
   * Without services only the start is checked, for one booking step.
   */
  async checkManualSlot(
    locationId: string,
    dto: SlotCheckRequestDto,
  ): Promise<SlotCheckResult> {
    const { business, slotItems, executionMode, candidatesByService } =
      await this.selections.resolve(locationId, dto, true);
    const date = dto.startAt.slice(0, 10);
    const startMinute = TimeUtils.hhmmToMinutes(dto.startAt.slice(11, 16));
    const parallel = executionMode === 'PARALLEL';
    let cursor = startMinute;
    const items = slotItems.map((item, index) => {
      const start = parallel ? startMinute : cursor;
      const end = start + item.durationMinutes;
      cursor = end;
      return {
        itemId: String(index),
        start,
        end,
        candidates: candidatesByService.get(item.serviceId) ?? [],
      };
    });
    const endMinute = Math.max(...items.map((item) => item.end));
    const staffIds = [
      ...new Set(
        items.flatMap((item) => item.candidates.map((staff) => staff.id)),
      ),
    ];
    const window = await this.loader.load({
      locationId,
      timezone: business.timezone,
      staffIds,
      from: date,
      to: date,
    });
    const checked = items.map((item) => ({
      ...item,
      conflicts: item.candidates.map((staff) => ({
        staffId: staff.id,
        conflict: this.engine.conflict(
          window,
          staff.id,
          date,
          item.start,
          item.end,
        ),
      })),
    }));
    const local = (minute: number) =>
      minute >= 1440
        ? `${TimeUtils.addDaysStr(date, 1)}T${TimeUtils.minutesToHHmm(minute - 1440)}:00`
        : `${date}T${TimeUtils.minutesToHHmm(minute)}:00`;
    const result: SlotCheckResult = {
      available: false,
      reason: null,
      staffId: null,
      conflictStart: null,
      conflictEnd: null,
      startAt: local(startMinute),
      endAt: local(endMinute),
    };
    const team = assignStaff(
      checked.map((item) => ({
        itemId: item.itemId,
        staffIds: item.conflicts
          .filter((entry) => !entry.conflict)
          .map((entry) => entry.staffId),
      })),
      parallel,
    );
    if (team) return { ...result, available: true };
    // Report the first service nobody can take; a single possible staff member gives a precise reason.
    const blocked = checked.find((item) =>
      item.conflicts.every((entry) => entry.conflict),
    );
    const only = blocked?.conflicts.length === 1 ? blocked.conflicts[0] : null;
    if (!only?.conflict)
      return { ...result, reason: SlotConflictReason.NO_STAFF };
    return {
      ...result,
      reason: only.conflict.reason,
      staffId: only.staffId,
      conflictStart: local(only.conflict.start),
      conflictEnd: local(only.conflict.end),
    };
  }

  getRescheduleSlots(
    locationId: string,
    items: CalendarRescheduleItem[],
    from: string,
    to: string,
  ): Promise<AvailableSlotsDayDto[]> {
    return this.collectRescheduleSlots(locationId, items, from, to, false);
  }

  /** `freedItemIds`: items of the visit the edit removes, they do not block it either. */
  getManualRescheduleSlots(
    locationId: string,
    items: CalendarRescheduleItem[],
    from: string,
    to: string,
    freedItemIds: readonly string[] = [],
  ): Promise<AvailableSlotsDayDto[]> {
    return this.collectRescheduleSlots(
      locationId,
      items,
      from,
      to,
      true,
      freedItemIds,
    );
  }

  /** The candidates free for [startAt, endAt) on `dateStr`, the local date of the start. */
  async filterAvailableStaff(
    locationId: string,
    candidates: { id: string }[],
    dateStr: string,
    startAt: Date,
    endAt: Date,
    timezone: string,
  ): Promise<{ id: string }[]> {
    if (
      !candidates.length ||
      TimeUtils.zonedDateStr(startAt, timezone) !== dateStr
    )
      return [];
    const window = await this.loader.load({
      locationId,
      timezone,
      staffIds: [...new Set(candidates.map((candidate) => candidate.id))],
      from: dateStr,
      to: dateStr,
      freshShifts: true,
    });
    return candidates.filter((candidate) =>
      this.engine.isFree(window, candidate.id, startAt, endAt, timezone),
    );
  }

  /**
   * The re-check under the staff-day slot locks, inside the write transaction: the first item
   * whose time is no longer free (shift, visits, blocks), or null. Existing items (`id`) do
   * not block themselves.
   */
  async findUnavailableSlot<T extends SlotCheckItem>(
    locationId: string,
    items: readonly T[],
    timezone: string,
    tx: Prisma.TransactionClient,
  ): Promise<T | null> {
    if (items.length === 0) return null;
    const dates = items
      .map((item) => TimeUtils.zonedDateStr(item.startAt, timezone))
      .sort();
    const window = await this.loader.load({
      locationId,
      timezone,
      staffIds: [...new Set(items.map((item) => item.staffId))],
      from: dates[0],
      to: dates[dates.length - 1],
      excludeItemIds: items.flatMap((item) => (item.id ? [item.id] : [])),
      tx,
    });
    return (
      items.find(
        (item) =>
          !this.engine.isFree(
            window,
            item.staffId,
            item.startAt,
            item.endAt,
            timezone,
          ),
      ) ?? null
    );
  }

  private async collectRescheduleSlots(
    locationId: string,
    items: CalendarRescheduleItem[],
    fromRaw: string,
    toRaw: string,
    manual: boolean,
    freedItemIds: readonly string[] = [],
  ): Promise<AvailableSlotsDayDto[]> {
    const { from, to } = this.manualSlotRange(fromRaw, toRaw);
    const location = await this.locationService.getBookingSettings(locationId);
    const now = new Date();
    const today = TimeUtils.zonedDateStr(now, location.timezone);
    const windowEnd = TimeUtils.addDaysStr(
      today,
      location.advanceBookingWindowDays - 1,
    );
    const first = from < today ? today : from;
    const last = !manual && to > windowEnd ? windowEnd : to;
    if (!items.length || first > last || hasStaffOverlap(items)) return [];
    const assignedStaff = await Promise.all(
      items.map((item) =>
        this.staff.resolveStaffForService(
          locationId,
          item.serviceId,
          item.staffId,
        ),
      ),
    );
    if (assignedStaff.some((candidates) => candidates.length === 0)) return [];
    const earliestStart = manual
      ? TimeUtils.localToUtc(`${today}T00:00:00`, location.timezone)
      : new Date(
          now.getTime() +
            Math.max(location.minimumBookingNoticeMinutes * 60_000, 1),
        );
    const spanDays = Math.ceil(
      (Math.max(...items.map((item) => item.endAt.getTime())) -
        Math.min(...items.map((item) => item.startAt.getTime()))) /
        86_400_000,
    );
    const window = await this.loader.load({
      locationId,
      timezone: location.timezone,
      staffIds: [...new Set(items.map((item) => item.staffId))],
      from: first,
      to: TimeUtils.addDaysStr(last, spanDays),
      excludeItemIds: [...items.map((item) => item.id), ...freedItemIds],
    });
    return this.slotDays(
      window.dates.filter((date) => date >= first && date <= last),
      (date) =>
        this.engine.rescheduleStarts(
          window,
          date,
          items,
          earliestStart,
          location.slotIntervalMinutes,
          location.timezone,
        ),
    );
  }

  private async publicSelection(
    locationId: string,
    dto: AvailableSlotsRequestDto,
  ) {
    const resolved = await this.selections.resolve(locationId, dto);
    if (resolved.business.bookingVisibility === BookingVisibility.PRIVATE) {
      throw new AppException(
        ErrorCode.BOOKING_NOT_AVAILABLE,
        HttpStatus.FORBIDDEN,
      );
    }
    return resolved;
  }

  /** Today, the last day of the advance-booking window and the minimum notice. */
  private publicClock(business: {
    timezone: string;
    advanceBookingWindowDays: number;
    minimumBookingNoticeMinutes: number;
  }) {
    const now = new Date();
    const today = TimeUtils.zonedDateStr(now, business.timezone);
    const earliestToday =
      TimeUtils.dateToMinutes(now, business.timezone) +
      business.minimumBookingNoticeMinutes;
    return {
      today,
      windowEnd: TimeUtils.addDaysStr(
        today,
        business.advanceBookingWindowDays - 1,
      ),
      earliestMinute: (date: string) => (date === today ? earliestToday : 0),
    };
  }

  /**
   * The requested page clamped to [today, windowEnd]; null when nothing is left. A missing
   * side makes a page of `PUBLIC_SLOT_PAGE_DAYS` with the other one.
   */
  private publicPage(
    range: PublicSlotRange,
    today: string,
    windowEnd: string,
  ): { from: string; to: string } | null {
    const span = PUBLIC_SLOT_PAGE_DAYS - 1;
    const from =
      range.from ?? (range.to ? TimeUtils.addDaysStr(range.to, -span) : today);
    const to = range.to ?? TimeUtils.addDaysStr(from, span);
    const first = from < today ? today : from;
    const last = to > windowEnd ? windowEnd : to;
    return first <= last ? { from: first, to: last } : null;
  }

  private loadFor(
    locationId: string,
    timezone: string,
    selection: CalendarSlotSelection,
    range: { from: string; to: string },
  ): Promise<AvailabilityWindow> {
    return this.loader.load({
      locationId,
      timezone,
      staffIds: selection.candidateStaff.map((staff) => staff.id),
      ...range,
    });
  }

  private startRequest(
    selection: CalendarSlotSelection,
    interval: number,
    earliestMinute: number,
  ) {
    return {
      items: selection.slotItems,
      parallel: selection.executionMode === 'PARALLEL',
      candidatesByService: selection.candidatesByService,
      earliestMinute,
      interval,
    };
  }

  private slotDays(
    dates: string[],
    minutesOf: (date: string) => number[],
  ): AvailableSlotsDayDto[] {
    return dates.flatMap((date) => {
      const minutes = minutesOf(date);
      return minutes.length
        ? [
            {
              date,
              slots: minutes.map((minute) => ({
                time: TimeUtils.minutesToHHmm(minute),
              })),
            },
          ]
        : [];
    });
  }

  private manualSlotRange(
    fromRaw: string,
    toRaw: string,
  ): { from: string; to: string } {
    const from = fromRaw.slice(0, 10);
    const to = toRaw.slice(0, 10);
    const span =
      (TimeUtils.dateOnly(to).getTime() - TimeUtils.dateOnly(from).getTime()) /
        86_400_000 +
      1;
    if (span > MANUAL_SLOT_RANGE_MAX_DAYS) {
      throw new AppException(
        ErrorCode.BOOKING_SLOT_RANGE_TOO_LONG,
        HttpStatus.BAD_REQUEST,
      );
    }
    return { from, to };
  }
}
