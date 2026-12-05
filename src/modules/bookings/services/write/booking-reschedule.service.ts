import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { hasStaffOverlap } from '../../../../shared/scheduling/has-staff-overlap.js';
import { resolveItemStaffAssignments } from '../../../../shared/scheduling/resolve-item-staff-assignments.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { BookingWriteHooks } from '../../interfaces/booking-write-hooks.interface.js';
import { BookingSlotLockService } from '../booking-slot-lock.service.js';
import {
  assertClientCanManageBooking,
  assertClientRescheduleTime,
  resolveClientRescheduleStart,
} from '../../rules/booking-client.rules.js';
import {
  clientNoticeSendAt,
  clientRescheduleClientNotice,
  staffRescheduleClientNotice,
} from '../../rules/booking-client-notice.rules.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { NotificationsService } from '../../../notifications/services/notifications.service.js';
import { BookingRepricing } from '../../interfaces/booking-repricing.interface.js';
import { BookingRepricingService } from './booking-repricing.service.js';

@Injectable()
export class BookingRescheduleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly calendar: CalendarFacade,
    private readonly staffService: StaffService,
    private readonly locationService: LocationService,
    private readonly orders: OrdersFacade,
    private readonly write: BookingWriteLockService,
    private readonly slots: BookingSlotLockService,
    private readonly notifications: NotificationsService,
    private readonly repricing: BookingRepricingService,
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly events: BookingEventsService,
  ) {}

  /** Hooks run in the same transaction: see BookingWriteHooks. */
  reschedule(
    old: BookingWithItems,
    dto: UpdateBookingDto,
    data: Prisma.BookingUpdateInput,
    actor: AuditActor,
    hooks: BookingWriteHooks = {},
  ): Promise<BookingWithItems> {
    return this.moveBooking(old, dto, data, actor, false, hooks);
  }

  /**
   * The client moves the booking: it is priced again at the new time by the rules it was booked
   * with (docs/pricing-stage5-api.md); a total other than expectedTotal is 409 PRICE_CHANGED.
   */
  rescheduleByClient(
    old: BookingWithItems,
    startAt: string,
    expectedTotal: string,
    actor: AuditActor,
  ): Promise<BookingWithItems> {
    assertClientCanManageBooking(old);
    const priced: { repricing: BookingRepricing | null } = { repricing: null };
    return this.moveBooking(old, { startAt }, {}, actor, true, {
      prepare: async (items) => {
        priced.repricing = await this.repricing.planClientMove(
          old,
          items,
          expectedTotal,
        );
        return this.repricing.bookingWrite(priced.repricing);
      },
      beforeLock: (tx) => this.repricing.holdLimits(tx, old, priced.repricing),
      // Draft products are priced at the new visit start.
      afterUpdate: (booking, tx) =>
        this.orders.repriceBookingDrafts(booking, tx),
    });
  }

  private async moveBooking(
    old: BookingWithItems,
    dto: UpdateBookingDto,
    data: Prisma.BookingUpdateInput,
    actor: AuditActor,
    clientInitiated = false,
    hooks: BookingWriteHooks = {},
  ): Promise<BookingWithItems> {
    this.assertHasItems(old);
    const location = await this.locationService.findById(old.locationId);
    const startAt = dto.startAt
      ? clientInitiated
        ? resolveClientRescheduleStart(dto.startAt, location.timezone)
        : TimeUtils.localToUtc(dto.startAt, location.timezone)
      : old.startAt;
    if (clientInitiated) {
      if (startAt.getTime() === old.startAt.getTime()) return old;
      assertClientRescheduleTime(startAt, location);
    }
    const manualInterval = dto.endAt !== undefined;
    const items = await this.movedItems(old, dto, startAt, location.timezone);
    // Prices of the new staff and time, if the caller re-prices.
    const priceWrite = (await hooks.prepare?.(items)) ?? {};
    const emailOnMove = clientInitiated
      ? false
      : (await this.clientNotifications.emailSettings(old.locationId))
          .staffRescheduled;
    return this.db.$transaction(
      async (tx) => {
        await hooks.beforeLock?.(tx);
        if (items.some((item) => item.endAt.getTime() > Date.now()))
          await this.write.lockActiveLocation(old.locationId, tx);
        const notice = await this.write.lockUnchangedBooking(tx, old);
        await this.slots.lockSlots(items, location.timezone, tx);
        if (!manualInterval) {
          for (const item of items)
            await this.assertStaffCanPerform(
              old.locationId,
              item.serviceId,
              item.staffId,
              tx,
            );
        }
        if (!manualInterval)
          await this.slots.assertSlotsAvailable(
            old.locationId,
            items,
            location.timezone,
            tx,
          );
        if (clientInitiated) {
          assertClientCanManageBooking(old);
          assertClientRescheduleTime(startAt, location);
        }
        await this.saveItemSchedule(old.locationId, items, tx);
        const nextStartAt = new Date(
          Math.min(...items.map((item) => item.startAt.getTime())),
        );
        const now = new Date();
        const updated = await tx.booking.update({
          where: { id: old.id },
          data: {
            ...data,
            ...priceWrite,
            startAt: nextStartAt,
            endAt: new Date(
              Math.max(...items.map((item) => item.endAt.getTime())),
            ),
            ...(clientInitiated
              ? clientRescheduleClientNotice({ ...old, ...notice })
              : staffRescheduleClientNotice(
                  { ...old, ...notice },
                  {
                    startAt: nextStartAt,
                    clientEmail: this.nextClientContact(
                      old,
                      data,
                      'clientEmail',
                    ),
                    clientPhone: this.nextClientContact(
                      old,
                      data,
                      'clientPhone',
                    ),
                  },
                  emailOnMove,
                  now,
                  clientNoticeSendAt(now, location.timezone),
                )),
          },
          include: bookingWithItemsInclude,
        });
        // Emails not yet sent name the old time.
        if (nextStartAt.getTime() !== old.startAt.getTime())
          await this.notifications.cancelPendingForBooking(old.id, tx);
        await this.events.edited(
          tx,
          old,
          updated,
          actor,
          dto.payrollNote?.trim() || null,
        );
        if (old.status === BookingStatus.COMPLETED)
          await this.orders.syncForBooking(tx, updated, actor);
        await hooks.afterUpdate?.(updated, tx);
        return updated;
        // The hooks may complete, sell and pay the visit in the same transaction.
      },
      { maxWait: 5_000, timeout: 30_000 },
    );
  }

  /**
   * The items a staff move (PUT bookings/:id with startAt, endAt or staff) gives, at their new
   * staff and time, checked as the move checks them before its transaction; nothing is written.
   */
  async plannedItems(
    old: BookingWithItems,
    dto: UpdateBookingDto,
  ): Promise<BookingWithItems['items']> {
    this.assertHasItems(old);
    const location = await this.locationService.findById(old.locationId);
    const startAt = dto.startAt
      ? TimeUtils.localToUtc(dto.startAt, location.timezone)
      : old.startAt;
    return this.movedItems(old, dto, startAt, location.timezone);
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
      dto.endAt !== undefined ? TimeUtils.localToUtc(dto.endAt, timezone) : null;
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

  async restoreBookingEvents(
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
    await this.saveItemSchedule(booking.locationId, booking.items, tx);
  }

  private nextClientContact(
    old: BookingWithItems,
    data: Prisma.BookingUpdateInput,
    field: 'clientEmail' | 'clientPhone',
  ): string | null {
    const next = data[field];
    return typeof next === 'string' || next === null ? next : old[field];
  }

  private async assignItemStaff(
    old: BookingWithItems,
    dto: UpdateBookingDto,
  ): Promise<BookingWithItems> {
    const assignments = resolveItemStaffAssignments(
      old.items.map((item) => item.id),
      old.executionMode,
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
    locationId: string,
    items: BookingWithItems['items'],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    for (const item of items) {
      const event = await this.calendar.saveBookingEvent(
        {
          eventId: item.calendarEventId,
          locationId,
          staffId: item.staffId,
          startAt: item.startAt,
          endAt: item.endAt,
        },
        tx,
      );
      await tx.bookingItem.update({
        where: { id: item.id },
        data: {
          staffId: item.staffId,
          staffName: item.staffName,
          startAt: item.startAt,
          endAt: item.endAt,
          calendarEventId: event.id,
        },
      });
    }
  }

  private manualIntervalItems(
    old: BookingWithItems,
    startAt: Date,
    endAt: Date,
  ): BookingWithItems['items'] {
    const items = [...old.items].sort((a, b) => a.sortOrder - b.sortOrder);
    const spans = items.map((item) => this.itemSpanMs(item));
    const totalSpan = spans.reduce((sum, span) => sum + span, 0);
    const totalActual = endAt.getTime() - startAt.getTime();
    const movedItems: BookingWithItems['items'] = [];
    let cursor = new Date(startAt);

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      const itemStart =
        old.executionMode === 'PARALLEL' ? new Date(startAt) : new Date(cursor);
      const itemEnd =
        old.executionMode === 'PARALLEL' || index === items.length - 1
          ? new Date(endAt)
          : new Date(
              itemStart.getTime() +
                Math.round((totalActual * spans[index]) / totalSpan),
            );
      if (itemEnd.getTime() <= itemStart.getTime()) {
        throw new AppException(
          ErrorCode.BOOKING_INVALID_INTERVAL,
          HttpStatus.BAD_REQUEST,
        );
      }

      movedItems.push({
        ...item,
        startAt: itemStart,
        endAt: itemEnd,
      });
      cursor = new Date(itemEnd);
    }

    return movedItems;
  }

  private itemSpanMs(item: BookingWithItems['items'][number]): number {
    return Math.max(
      item.endAt.getTime() - item.startAt.getTime(),
      item.serviceDuration * 60_000,
      1,
    );
  }
}
