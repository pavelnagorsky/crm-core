import { HttpStatus, Injectable } from '@nestjs/common';
import { DurationMode, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { hasStaffOverlap } from '../../../calendar/rules/has-staff-overlap.js';
import { stageIntervals } from '../../../calendar/rules/stage-layout.js';
import {
  resolveItemStaffAssignments,
  visitStaffLines,
} from '../../../calendar/rules/resolve-item-staff-assignments.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { ClientActionOptions } from '../../interfaces/client-action-options.interface.js';
import { BookingMove } from '../../interfaces/booking-move.interface.js';
import { BookingSlotLockService } from '../booking-slot-lock.service.js';
import { StaffDayLock } from '../../../calendar/services/availability/staff-day-lock.service.js';
import { BookingCompositionService } from '../booking-composition.service.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { LineTiming } from '../../../calendar/interfaces/line-timing.interface.js';
import { cabinetDuration } from '../../../services/rules/booking-line.rules.js';
import {
  assertClientCanManageBooking,
  assertClientRescheduleTime,
  resolveClientRescheduleStart,
  statusAfterClientMove,
} from '../../rules/booking-client.rules.js';
import { BookingStatusStepWriter } from './booking-status-step.writer.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { BookingRepricingService } from './booking-repricing.service.js';
import { isSessionParticipant } from '../../rules/group-participant.rules.js';
import { isNewItem } from '../../rules/booking-composition.rules.js';
import { BookingComposition } from '../../interfaces/booking-composition.interface.js';

@Injectable()
export class BookingRescheduleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly staffService: StaffService,
    private readonly locationService: LocationService,
    private readonly orders: OrdersFacade,
    private readonly write: BookingWriteLockService,
    private readonly staffDays: StaffDayLock,
    private readonly slots: BookingSlotLockService,
    private readonly repricing: BookingRepricingService,
    private readonly events: BookingEventsService,
    private readonly statusSteps: BookingStatusStepWriter,
    private readonly composition: BookingCompositionService,
    private readonly calendar: CalendarFacade,
  ) {}

  /**
   * The client moves the booking: it is priced again at the new time by the rules it was booked
   * with (docs/pricing-stage5-api.md); a total other than expectedTotal is 409 PRICE_CHANGED.
   */
  async rescheduleByClient(
    old: BookingWithItems,
    startAt: string,
    expectedTotal: string,
    actor: AuditActor,
    { viaBot }: ClientActionOptions = {},
  ): Promise<BookingWithItems> {
    const move = await this.planMove(old, { startAt }, true);
    if (move.startAt.getTime() === old.startAt.getTime()) return old;
    const repricing = await this.repricing.planClientMove(
      old,
      move.items,
      expectedTotal,
    );
    const priceWrite = this.repricing.bookingWrite(repricing);
    const status = statusAfterClientMove(old, move.location);
    return withTransactionRetry('booking.move', () =>
      this.db.$transaction(
        async (tx) => {
          await this.repricing.holdLimits(tx, old, repricing);
          await this.write.lockUnchangedBooking(tx, old);
          const schedule = await this.applyMove(tx, old, move);
          const updated = await tx.booking.update({
            where: { id: old.id },
            data: { ...priceWrite, ...schedule, ...(status && { status }) },
            include: bookingWithItemsInclude,
          });
          if (status) await this.statusSteps.write(tx, old.id, status, actor);
          await this.events.edited(
            tx,
            old,
            updated,
            actor,
            null,
            undefined,
            viaBot,
          );
          // Draft products are priced at the new visit start.
          await this.orders.repriceBookingDrafts(updated, tx);
          return updated;
        },
        { maxWait: 5_000, timeout: 30_000 },
      ),
    );
  }

  /**
   * Before the transaction: the items a move (PUT bookings/:id with startAt, endAt or staff, or
   * a client move) gives, at their new staff and time, checked without locks; nothing is written.
   */
  async planMove(
    old: BookingWithItems,
    dto: UpdateBookingDto,
    clientInitiated = false,
    composition: BookingComposition | null = null,
  ): Promise<BookingMove> {
    this.assertHasItems(old);
    const location = await this.locationService.findById(old.locationId);
    if (clientInitiated) assertClientCanManageBooking(old, location);
    const startAt = dto.startAt
      ? clientInitiated
        ? resolveClientRescheduleStart(dto.startAt, location.timezone)
        : TimeUtils.localToUtc(dto.startAt, location.timezone)
      : old.startAt;
    if (clientInitiated && startAt.getTime() !== old.startAt.getTime())
      assertClientRescheduleTime(startAt, location);
    // The services after the edit go where the move puts the visit.
    const composed = composition ? { ...old, items: composition.items } : old;
    // Custom time is booked over the schedule: added services are not checked either.
    const manualInterval =
      dto.endAt !== undefined ||
      (composition !== null && (dto.isCustomTime ?? old.isCustomTime));
    return {
      location,
      startAt,
      items: await this.movedItems(
        composed,
        dto,
        startAt,
        location.timezone,
        composition?.timings ?? (await this.composition.timings(old)),
        manualInterval,
      ),
      manualInterval,
      clientInitiated,
      removedIds: composition?.removedIds ?? [],
    };
  }

  /**
   * Everyone the whole visit may be moved to (`staffId` of PUT bookings/:id), by name, whatever the time: the same
   * lines and the same check as the move itself. A service has performers of one kind only, so a room moves to rooms.
   */
  async moveTargets(
    booking: BookingWithItems,
  ): Promise<{ id: string; name: string }[]> {
    const lines = visitStaffLines(booking.items);
    if (isSessionParticipant(booking) || !lines) return [];
    const services = [...new Set(lines.map((line) => line.serviceId))];
    const [first = [], ...rest] = await Promise.all(
      services.map((serviceId) =>
        this.performers(booking.locationId, serviceId),
      ),
    );
    const ids = first
      .map((member) => member.id)
      .filter((id) =>
        rest.every((members) => members.some((member) => member.id === id)),
      );
    const names = await this.staffService.namesByIds(ids);
    return ids
      .map((id) => ({ id, name: names.get(id) ?? '' }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  /**
   * The move in the booking transaction, after the booking lock: the active location (a visit
   * not over yet), the staff-day slots, the checks again under them and the items at their new
   * staff and time. Returns the booking interval to write.
   */
  async applyMove(
    tx: Prisma.TransactionClient,
    old: BookingWithItems,
    move: BookingMove,
  ): Promise<Pick<Prisma.BookingUpdateInput, 'startAt' | 'endAt'>> {
    const { items, location } = move;
    if (items.some((item) => item.endAt.getTime() > Date.now()))
      await this.locationService.lockActive(tx, old.locationId);
    await this.staffDays.lock(tx, items, location.timezone);
    // Removed services free their time before the added ones are checked against it.
    if (move.removedIds.length > 0)
      await tx.bookingItem.deleteMany({
        where: { id: { in: move.removedIds }, bookingId: old.id },
      });
    if (!move.manualInterval) {
      for (const item of items)
        await this.assertStaffCanPerform(
          old.locationId,
          item.serviceId,
          item.staffId,
          tx,
        );
      await this.slots.assertSlotsAvailable(
        old.locationId,
        items,
        location.timezone,
        tx,
      );
    }
    if (move.clientInitiated) {
      assertClientCanManageBooking(old, location);
      assertClientRescheduleTime(move.startAt, location);
    }
    // Added items are stored with their prices by the booking write.
    await this.saveItemSchedule(
      items.filter((item) => !isNewItem(item)),
      tx,
    );
    const starts = items.map((item) => item.startAt.getTime());
    const ends = items.map((item) => item.endAt.getTime());
    return {
      startAt: new Date(Math.min(...starts)),
      endAt: new Date(Math.max(...ends)),
    };
  }

  private assertHasItems(old: BookingWithItems): void {
    if (old.items.length === 0)
      throw new AppException(
        ErrorCode.BOOKING_SERVICE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
  }

  /**
   * The items at their new staff and time: shifted with the start, or spread over [start, end].
   * A shifted line lays its end again (docs/resources-rental-tech.md, 5.1): the service, then the
   * buffer cut by the shift of its staff member, so it returns when the line moves off the close.
   */
  private async movedItems(
    old: BookingWithItems,
    dto: UpdateBookingDto,
    startAt: Date,
    timezone: string,
    timings: ReadonlyMap<string, LineTiming | null>,
    manualInterval: boolean,
  ): Promise<BookingWithItems['items']> {
    const endAt =
      dto.endAt !== undefined
        ? TimeUtils.localToUtc(dto.endAt, timezone)
        : null;
    if (endAt && endAt.getTime() <= startAt.getTime()) {
      throw new AppException(
        ErrorCode.BOOKING_INVALID_INTERVAL,
        HttpStatus.BAD_REQUEST,
      );
    }
    const assigned = await this.assignItemStaff(old, dto);
    const items = endAt
      ? await this.customLengths(
          this.manualIntervalItems(assigned, startAt, endAt),
        )
      : await this.shiftItems(
          assigned,
          startAt,
          timings,
          manualInterval ? null : timezone,
        );
    if (hasStaffOverlap(items)) {
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_OVERLAP,
        HttpStatus.BAD_REQUEST,
      );
    }
    return items;
  }

  /** A cancelled visit comes back at its time: lock its staff days and re-check them. */
  async assertRestorable(
    booking: BookingWithItems,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const { timezone } = await this.locationService.getLocale(
      booking.locationId,
      tx,
    );
    await this.staffDays.lock(tx, booking.items, timezone);
    await this.slots.assertSlotsAvailable(
      booking.locationId,
      booking.items,
      timezone,
      tx,
    );
  }

  private async assignItemStaff(
    old: BookingWithItems,
    dto: UpdateBookingDto,
  ): Promise<BookingWithItems> {
    const assignments = resolveItemStaffAssignments(
      old.items,
      dto.staffId,
      dto.staffAssignments,
    );
    const items = await Promise.all(
      old.items.map(async (item) => {
        const staffId = assignments.get(item.id);
        if (!staffId) return item;
        await this.assertStaffCanPerform(
          old.locationId,
          item.serviceId,
          staffId,
        );
        const staff = await this.staffService.findById(staffId);
        return {
          ...item,
          staffId,
          staffName: staff.name,
          staffKind: staff.kind,
        };
      }),
    );
    return { ...old, items };
  }

  /**
   * Every item by the same amount. A line with its timing ends after its service and whole
   * buffer, cut by the shift of its staff member when `timezone` is given (null: booked over
   * the schedule, nothing is cut); a custom time line keeps its length.
   */
  private async shiftItems(
    old: BookingWithItems,
    startAt: Date,
    timings: ReadonlyMap<string, LineTiming | null>,
    timezone: string | null,
  ): Promise<BookingWithItems['items']> {
    const delta = startAt.getTime() - old.startAt.getTime();
    const shifted = old.items.map((item) => {
      const start = new Date(item.startAt.getTime() + delta);
      const timing = timings.get(item.id) ?? null;
      return {
        ...item,
        startAt: start,
        endAt: timing
          ? new Date(
              start.getTime() +
                (timing.serviceMinutes + timing.bufferMinutes) * 60_000,
            )
          : new Date(item.endAt.getTime() + delta),
      };
    });
    const timed = shifted.filter((item) => timings.get(item.id));
    if (!timezone || timed.length === 0) return shifted;
    const ends = await this.calendar.lineEnds(
      old.locationId,
      timed.map((item) => ({
        staffId: item.staffId,
        startAt: item.startAt,
        ...timings.get(item.id)!,
      })),
      timezone,
    );
    const cut = new Map(timed.map((item, index) => [item.id, ends[index]]));
    return shifted.map((item) => ({
      ...item,
      endAt: cut.get(item.id) ?? item.endAt,
    }));
  }

  private async assertStaffCanPerform(
    locationId: string,
    serviceId: string,
    staffId?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    if (!staffId) return;
    const candidates = await this.performers(
      locationId,
      serviceId,
      staffId,
      tx,
    );
    if (candidates.length === 0)
      throw new AppException(
        ErrorCode.BOOKING_STAFF_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
  }

  private performers(
    locationId: string,
    serviceId: string,
    staffId?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<{ id: string }[]> {
    return this.staffService.resolveStaffForService(
      locationId,
      serviceId,
      staffId,
      tx,
    );
  }

  private async saveItemSchedule(
    items: BookingWithItems['items'],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    for (const item of items) {
      await tx.bookingItem.update({
        where: { id: item.id },
        data: {
          staffId: item.staffId,
          staffName: item.staffName,
          stage: item.stage,
          startAt: item.startAt,
          endAt: item.endAt,
          serviceDuration: item.serviceDuration,
          people: item.people,
        },
      });
    }
  }

  /**
   * An hourly line laid over a custom interval lasts that interval (docs/resources-rental-tech.md,
   * 5.1), any multiple of 5 like a length the cabinet picks. A new length drops the custom price:
   * it was set for the old one, the line is priced again.
   */
  private async customLengths(
    items: BookingWithItems['items'],
  ): Promise<BookingWithItems['items']> {
    const services = await this.composition.lineServices(
      items[0].locationId,
      items,
    );
    return items.map((item) => {
      if (services.get(item.serviceId)?.durationMode !== DurationMode.RANGE)
        return item;
      const minutes = cabinetDuration(
        (item.endAt.getTime() - item.startAt.getTime()) / 60_000,
      );
      return minutes === item.serviceDuration
        ? item
        : { ...item, serviceDuration: minutes, customPrice: null };
    });
  }

  /** A custom end: stages share the interval by their length (docs/booking-stages-api.md). */
  private manualIntervalItems(
    old: BookingWithItems,
    startAt: Date,
    endAt: Date,
  ): BookingWithItems['items'] {
    const items = [...old.items].sort((a, b) => a.sortOrder - b.sortOrder);
    const intervals = stageIntervals(
      items.map((item) => ({
        stage: item.stage,
        serviceMinutes: this.itemSpanMs(item) / 60_000,
        bufferMinutes: 0,
      })),
      startAt,
      endAt,
    );
    return items.map((item, index) => ({ ...item, ...intervals[index] }));
  }

  private itemSpanMs(item: BookingWithItems['items'][number]): number {
    return Math.max(
      item.endAt.getTime() - item.startAt.getTime(),
      item.serviceDuration * 60_000,
      1,
    );
  }
}
