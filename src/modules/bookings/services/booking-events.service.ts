import { Injectable, Logger } from '@nestjs/common';
import { durationText } from '../../../shared/time/duration-text.js';
import {
  groupLinesForText,
  peopleText,
} from '../rules/booking-lines-text.rules.js';
import {
  BookingStatus as BookingStatusValue,
  CancelledBy,
  Prisma,
} from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { BOOKING_AUDIT_FIELDS } from '../fields/booking.fields.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';
import { AuditPayload } from '../../audit/interfaces/audit-payload.interface.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventAudit } from '../../domain-events/interfaces/domain-event-audit.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { BookingEventOrigin } from '../enums/booking-event-origin.enum.js';
import { BookingCreatedOrigin } from '../interfaces/booking-created-origin.interface.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { CancellationInitiator } from '../enums/cancellation-initiator.enum.js';
import {
  BookingCancelled,
  BookingCompleted,
  BookingConfirmed,
  BookingCreated,
  BookingDeleted,
  BookingPaid,
  BookingRescheduled,
  BookingRestored,
  BookingReviewRequestDue,
  BookingStatusChanged,
  BookingUpdated,
  BOOKING_STATE_EVENTS,
} from '../events/booking.events.js';
import { AbonementReleaseRequest } from '../interfaces/abonement-release-request.interface.js';
import { BookingAfter } from '../interfaces/booking-after.interface.js';
import { BookingItemWithAdjustments } from '../interfaces/booking-item-with-adjustments.interface.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { bookingChanges } from '../rules/booking-changes.rules.js';
import { servicesTotal } from '../rules/booking-services-total.rules.js';
import {
  BOOKING_AFTER_SELECT,
  toBookingAfter,
} from '../utils/booking-after.js';
import { toBookingBefore } from '../utils/booking-before.js';
import { withHourly } from '../utils/booking-item-hourly.js';

type Tx = Prisma.TransactionClient;
type BookingRef = Pick<BookingWithItems, 'id' | 'locationId'>;

/**
 * Publishes the domain events of a booking, each in the transaction of its change and with its
 * audit entry. One action, one event.
 */
@Injectable()
export class BookingEventsService {
  private readonly logger = new Logger(BookingEventsService.name);

  constructor(
    private readonly publisher: DomainEventPublisher,
    private readonly locationService: LocationService,
  ) {}

  async created(
    tx: Tx,
    booking: BookingWithItems,
    actor: AuditActor,
    currency: string,
    bundleTitle: string | null,
    { origin, abonementRanOut }: BookingCreatedOrigin = {},
  ): Promise<void> {
    await this.publish(
      tx,
      booking,
      actor,
      BookingCreated,
      {
        bookingId: booking.id,
        number: booking.number,
        status: booking.status,
        ...(origin && { origin }),
        ...(abonementRanOut && { abonementRanOut: true }),
      },
      this.audit(booking, AuditEvent.BOOKING_CREATED, AuditActionType.CREATE, {
        number: booking.number,
        items: booking.items.map((item) => ({
          serviceName: item.serviceTitle,
          staffName: item.staffName,
          price: MoneyUtils.format(item.customPrice ?? item.chargedPrice),
          ...(!item.clientShare && { guest: true }),
          ...(item.people > 1 && { people: item.people }),
        })),
        // People of a company; guests of a resource line are on the line itself.
        ...(booking.items.some((item) => !item.clientShare) && {
          partySize: booking.partySize,
        }),
        startTime: booking.startAt.toISOString(),
        endTime: booking.endAt.toISOString(),
        totalPrice: MoneyUtils.format(servicesTotal(booking.items)),
        currency,
        channel: booking.channel,
        status: booking.status,
        isCustomTime: booking.isCustomTime,
        ...(bundleTitle ? { bundleTitle } : {}),
      }),
    );
  }

  /**
   * An edit of the booking by staff or a move by the client: `BookingRescheduled` when its time
   * changed, otherwise `BookingUpdated` when anything changed, else nothing. Both name what
   * changed; the journal entry is written only when a field it shows changed.
   */
  async edited(
    tx: Tx,
    old: BookingWithItems,
    updated: BookingWithItems,
    actor: AuditActor,
    payrollNote: string | null = null,
    origin?: BookingEventOrigin,
    viaBot = false,
  ): Promise<void> {
    const changed = bookingChanges(old, updated);
    if (changed.length === 0) return;
    const changes = [
      ...diffFields(old, updated, BOOKING_AUDIT_FIELDS),
      ...this.itemValueChanges(
        old,
        updated,
        'staffName',
        (item) => item.staffName,
      ),
      ...this.itemValueChanges(old, updated, 'serviceDuration', (item) =>
        durationText(item.serviceDuration),
      ),
      ...this.itemValueChanges(old, updated, 'people', (item) =>
        peopleText(item.people),
      ),
      ...this.itemValueChanges(old, updated, 'customPrice', (item) =>
        item.customPrice == null ? null : MoneyUtils.format(item.customPrice),
      ),
    ];
    const moved =
      old.startAt.getTime() !== updated.startAt.getTime() ||
      old.endAt.getTime() !== updated.endAt.getTime();
    const currency = changes.some((change) => change.field === 'customPrice')
      ? (await this.locationService.getLocale(old.locationId, tx)).currency
      : undefined;
    this.logger.log(
      `booking updated: id=${old.id} locationId=${old.locationId} changed=${changed.join(',')}`,
    );
    const audit =
      changes.length > 0
        ? this.audit(old, AuditEvent.BOOKING_UPDATED, AuditActionType.MODIFY, {
            changes,
            ...(currency ? { currency } : {}),
          })
        : null;
    const before = toBookingBefore(old);
    if (moved)
      await this.publish(
        tx,
        old,
        actor,
        BookingRescheduled,
        {
          bookingId: old.id,
          before,
          changed,
          previousServicesTotal: servicesTotal(old.items).toFixed(2),
          ...(origin && { origin }),
          ...(viaBot && { viaBot }),
          ...noteOf(payrollNote),
        },
        audit,
      );
    else
      await this.publish(
        tx,
        old,
        actor,
        BookingUpdated,
        {
          bookingId: old.id,
          before,
          changed,
          ...(origin && { origin }),
          ...noteOf(payrollNote),
        },
        audit,
      );
  }

  /**
   * Items taken off an abonement by the system (freeze, transfer, refund, voided sale) and
   * priced again: `BookingUpdated` with the reason, the journal shows the abonement and the
   * prices of those items.
   */
  async abonementReleased(
    tx: Tx,
    old: BookingWithItems,
    updated: BookingWithItems,
    reason: AbonementReleaseRequest['reason'],
  ): Promise<void> {
    const changes = [
      ...this.itemValueChanges(
        old,
        updated,
        'abonement',
        (item: BookingItemWithAdjustments) =>
          item.abonementAccountId === null
            ? null
            : (item.abonementCounter?.account.name ?? item.abonementAccountId),
      ),
      ...this.itemValueChanges(old, updated, 'price', (item) =>
        MoneyUtils.format(item.customPrice ?? item.chargedPrice),
      ),
    ];
    const { currency } = await this.locationService.getLocale(old.locationId);
    await this.publish(
      tx,
      old,
      SYSTEM_ACTOR,
      BookingUpdated,
      {
        bookingId: old.id,
        before: toBookingBefore(old),
        changed: bookingChanges(old, updated),
        abonementRelease: reason,
      },
      this.audit(old, AuditEvent.BOOKING_UPDATED, AuditActionType.MODIFY, {
        changes,
        currency,
        reason,
      }),
    );
  }

  /**
   * A status change from the status field or the client's confirmation: a cancelled booking
   * brought back is restored, a visit closed is completed, a request taken is confirmed.
   */
  statusChanged(
    tx: Tx,
    old: BookingWithItems,
    to: BookingStatus,
    actor: AuditActor,
    reason: string | null,
    payrollNote: string | null = null,
  ): Promise<void> {
    const audit = this.audit(
      old,
      AuditEvent.BOOKING_STATUS_CHANGED,
      AuditActionType.MODIFY,
      { from: old.status, to, ...(reason ? { reason } : {}) },
    );
    const bookingId = old.id;
    if (
      old.status === BookingStatus.CANCELLED &&
      to !== BookingStatus.CANCELLED
    )
      return this.publish(
        tx,
        old,
        actor,
        BookingRestored,
        { bookingId, before: toBookingBefore(old), ...noteOf(payrollNote) },
        audit,
      );
    if (
      to === BookingStatus.COMPLETED &&
      old.status !== BookingStatus.COMPLETED
    )
      return this.publish(
        tx,
        old,
        actor,
        BookingCompleted,
        { bookingId, ...noteOf(payrollNote) },
        audit,
      );
    if (to === BookingStatus.CONFIRMED && old.status === BookingStatus.PENDING)
      return this.publish(
        tx,
        old,
        actor,
        BookingConfirmed,
        { bookingId, before: toBookingBefore(old), ...noteOf(payrollNote) },
        audit,
      );
    return this.publish(
      tx,
      old,
      actor,
      BookingStatusChanged,
      {
        bookingId,
        from: old.status,
        to: to as BookingStatusValue,
        ...noteOf(payrollNote),
      },
      audit,
    );
  }

  /** Completed by a payment or the cron; `from` is the status before. */
  completed(
    tx: Tx,
    booking: BookingRef,
    from: BookingStatus,
    actor: AuditActor,
  ): Promise<void> {
    return this.publish(
      tx,
      booking,
      actor,
      BookingCompleted,
      { bookingId: booking.id },
      this.audit(
        booking,
        AuditEvent.BOOKING_STATUS_CHANGED,
        AuditActionType.MODIFY,
        { from, to: BookingStatus.COMPLETED },
      ),
    );
  }

  /** `initiator` - who decided to cancel (P1); the journal falls back to the channel without it. */
  cancelled(
    tx: Tx,
    old: BookingWithItems,
    actor: AuditActor,
    cancelledBy: CancelledBy,
    reason: string | null,
    removedDraftProductItems: Record<string, unknown>[],
    payrollNote: string | null = null,
    initiator?: CancellationInitiator,
    origin?: BookingEventOrigin,
  ): Promise<void> {
    return this.publish(
      tx,
      old,
      actor,
      BookingCancelled,
      {
        bookingId: old.id,
        before: toBookingBefore(old),
        reason,
        ...(initiator ? { initiator } : {}),
        ...(origin && { origin }),
        ...noteOf(payrollNote),
      },
      this.audit(old, AuditEvent.BOOKING_CANCELLED, AuditActionType.MODIFY, {
        cancelledBy,
        ...(initiator ? { initiator } : {}),
        reason: reason ?? undefined,
        removedDraftProductItems,
      }),
    );
  }

  async deleted(
    tx: Tx,
    old: BookingWithItems,
    actor: AuditActor,
    removedDraftProductItems: Record<string, unknown>[],
    payrollNote: string | null = null,
  ): Promise<void> {
    const { resource } = await this.locationService.getTerms(
      old.locationId,
      tx,
    );
    return this.publish(
      tx,
      old,
      actor,
      BookingDeleted,
      {
        bookingId: old.id,
        before: toBookingBefore(old),
        ...noteOf(payrollNote),
      },
      this.audit(old, AuditEvent.BOOKING_DELETED, AuditActionType.DELETE, {
        // «Пул · 2 ч · 2 стола».
        serviceTitles: groupLinesForText(
          old.items.map(withHourly),
          resource,
        ).join(', '),
        removedDraftProductItems,
      }),
    );
  }

  /** A payment of the visit recorded; the payment has its own journal entry. */
  paid(tx: Tx, booking: BookingRef, actor: AuditActor): Promise<void> {
    return this.publish(tx, booking, actor, BookingPaid, {
      bookingId: booking.id,
    });
  }

  reviewRequestDue(tx: Tx, booking: BookingRef): Promise<void> {
    // The booking itself does not change: no new version.
    return this.publish(
      tx,
      booking,
      SYSTEM_ACTOR,
      BookingReviewRequestDue,
      { bookingId: booking.id },
      null,
      false,
    );
  }

  /**
   * The one place that raises the version of a booking: every path that changes it publishes an
   * event, so none can forget. A state event also carries `after`, the booking as the action left it.
   */
  private async publish<TData extends { bookingId: string }>(
    tx: Tx,
    booking: BookingRef,
    actor: AuditActor,
    type: DomainEventType<TData>,
    data: TData extends { after: BookingAfter } ? Omit<TData, 'after'> : TData,
    audit: DomainEventAudit | null = null,
    changesBooking = true,
  ): Promise<void> {
    const version = changesBooking
      ? await this.raiseVersion(tx, booking)
      : undefined;
    const isStateEvent = BOOKING_STATE_EVENTS.some(
      (event) => event.type === type.type,
    );
    const body = isStateEvent
      ? { ...data, after: await this.after(tx, booking) }
      : data;
    await this.publisher.publish(tx, type, {
      locationId: booking.locationId,
      actor,
      subject: {
        type: AuditEntity.BOOKING,
        id: booking.id,
        ...(version === undefined ? {} : { version }),
      },
      data: body as TData,
      audit,
    });
  }

  private async raiseVersion(tx: Tx, booking: BookingRef): Promise<number> {
    const rows = await tx.$queryRaw<
      { version: number }[]
    >`UPDATE "Booking" SET "version" = "version" + 1 WHERE "id" = ${booking.id} RETURNING "version"`;
    if (!rows[0]) throw new Error(`Booking ${booking.id} not found`);
    return rows[0].version;
  }

  private async after(tx: Tx, booking: BookingRef): Promise<BookingAfter> {
    const row = await tx.booking.findUniqueOrThrow({
      where: { id: booking.id },
      select: BOOKING_AFTER_SELECT,
    });
    return toBookingAfter(row);
  }

  private audit(
    booking: BookingRef,
    eventType: AuditEvent,
    actionType: AuditActionType,
    payload: AuditPayload | Record<string, unknown>,
  ): DomainEventAudit {
    return {
      entityType: AuditEntity.BOOKING,
      entityId: booking.id,
      eventType,
      actionType,
      payload: payload as AuditPayload,
    };
  }

  private itemValueChanges(
    old: BookingWithItems,
    updated: BookingWithItems,
    field: string,
    read: (item: BookingWithItems['items'][number]) => string | null,
  ): AuditFieldChange[] {
    const nextById = new Map(updated.items.map((item) => [item.id, item]));
    const multiple = old.items.length > 1;
    const changes: AuditFieldChange[] = [];
    for (const item of old.items) {
      const next = nextById.get(item.id);
      if (!next) continue;
      const from = read(item);
      const to = read(next);
      if (from === to) continue;
      const text = (value: string | null) => {
        if (value == null) return '-';
        return multiple ? `${item.serviceTitle}: ${value}` : value;
      };
      changes.push({ field, from: text(from), to: text(to) });
    }
    return changes;
  }
}

/** The manager's note for the masters goes into the event only when there is one. */
function noteOf(payrollNote: string | null): { payrollNote?: string } {
  return payrollNote ? { payrollNote } : {};
}
