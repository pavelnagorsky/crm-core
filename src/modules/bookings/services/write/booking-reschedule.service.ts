import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { withTransactionRetry } from '../../../../shared/database/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { hasStaffOverlap } from '../../../calendar/rules/has-staff-overlap.js';
import { resolveItemStaffAssignments } from '../../../calendar/rules/resolve-item-staff-assignments.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { BookingMove } from '../../interfaces/booking-move.interface.js';
import { BookingSlotLockService } from '../booking-slot-lock.service.js';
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
import {
  BookingComposition,
  isNewItem,
} from '../../rules/booking-composition.rules.js';

@Injectable()
export class BookingRescheduleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly staffService: StaffService,
    private readonly locationService: LocationService,
    private readonly orders: OrdersFacade,
    private readonly write: BookingWriteLockService,
    private readonly slots: BookingSlotLockService,
    private readonly repricing: BookingRepricingService,
    private readonly events: BookingEventsService,
    private readonly statusSteps: BookingStatusStepWriter,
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
          await this.events.edited(tx, old, updated, actor, null);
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
    return {
      location,
      startAt,
      items: await this.movedItems(composed, dto, startAt, location.timezone),
      // Custom time is booked over the schedule: added services are not checked either.
      manualInterval:
        dto.endAt !== undefined ||
        (composition !== null && (dto.isCustomTime ?? old.isCustomTime)),
      clientInitiated,
      removedIds: composition?.removedIds ?? [],
    };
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
    await this.slots.lockSlots(items, location.timezone, tx);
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

  /** The items at their new staff and time: shifted with the start, or spread over [start, end]. */
  private async movedItems(
    old: BookingWithItems,
    dto: UpdateBookingDto,
    startAt: Date,
    timezone: string,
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
      ? this.manualIntervalItems(assigned, startAt, endAt)
      : this.shiftItems(assigned, startAt);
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
    );
    await this.slots.lockSlots(booking.items, timezone, tx);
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
        return { ...item, staffId, staffName: staff.name };
      }),
    );
    return { ...old, items };
  }

  private shiftItems(
    old: BookingWithItems,
    startAt: Date,
  ): BookingWithItems['items'] {
    const delta = startAt.getTime() - old.startAt.getTime();
    return old.items.map((item) => {
      return {
        ...item,
        startAt: new Date(item.startAt.getTime() + delta),
        endAt: new Date(item.endAt.getTime() + delta),
      };
    });
  }

  private async assertStaffCanPerform(
    locationId: string,
    serviceId: string,
    staffId?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    if (!staffId) return;
    const candidates = await this.staffService.resolveStaffForService(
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
          startAt: item.startAt,
          endAt: item.endAt,
        },
      });
    }
  }

  /**
   * A custom end: every stage gets a share of the interval by its length (its longest line),
   * every line of a stage takes the whole stage interval, the last stage ends at `endAt`.
   */
  private manualIntervalItems(
    old: BookingWithItems,
    startAt: Date,
    endAt: Date,
  ): BookingWithItems['items'] {
    const items = [...old.items].sort((a, b) => a.sortOrder - b.sortOrder);
    const stageSpans: number[] = [];
    for (const item of items)
      stageSpans[item.stage] = Math.max(
        stageSpans[item.stage] ?? 0,
        this.itemSpanMs(item),
      );
    const totalSpan = stageSpans.reduce((sum, span) => sum + span, 0);
    const totalActual = endAt.getTime() - startAt.getTime();
    const bounds: { startAt: Date; endAt: Date }[] = [];
    let cursor = startAt.getTime();
    for (let stage = 0; stage < stageSpans.length; stage += 1) {
      const stageEnd =
        stage === stageSpans.length - 1
          ? endAt.getTime()
          : cursor + Math.round((totalActual * stageSpans[stage]) / totalSpan);
      if (stageEnd <= cursor) {
        throw new AppException(
          ErrorCode.BOOKING_INVALID_INTERVAL,
          HttpStatus.BAD_REQUEST,
        );
      }
      bounds.push({ startAt: new Date(cursor), endAt: new Date(stageEnd) });
      cursor = stageEnd;
    }
    return items.map((item) => ({ ...item, ...bounds[item.stage] }));
  }

  private itemSpanMs(item: BookingWithItems['items'][number]): number {
    return Math.max(
      item.endAt.getTime() - item.startAt.getTime(),
      item.serviceDuration * 60_000,
      1,
    );
  }
}
