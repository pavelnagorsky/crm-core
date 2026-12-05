import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import {
  BookingCancelled,
  BookingCompleted,
  BookingCreated,
  BookingDeleted,
  BookingRescheduled,
  BookingRestored,
  BookingStatusChanged,
} from '../../bookings/events/booking.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import {
  CLIENT_BOOKING_NOTICE_QUEUE,
  NOTICE_ACTIVE_STATUSES,
} from '../constants/client-notification-events.constants.js';
import { BookingNoticeChange } from '../interfaces/booking-notice-change.interface.js';
import { BookingNoticeState } from '../interfaces/booking-notice-state.interface.js';
import {
  clientMovedNotice,
  createdNotice,
  noticeSendAt,
  restoredNotice,
  staffCancelledNotice,
  staffMovedNotice,
} from '../rules/booking-notice.rules.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';

type Message<E> = DomainEventMessage<DomainEventData<E>>;

/**
 * Keeps the pending notice of a staff change in step with the booking (docs/refactoring-plan.md,
 * D11): a staff creation, move or cancellation waits out the undo window, and a series of changes
 * in the window ends in one notice with the "was" of its first change. Bookings only publish
 * their events. Handlers of one booking run one by one; each event is applied once.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_BOOKING_NOTICE_QUEUE)
export class BookingNoticeScheduler {
  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly bookings: SmsBookingReader,
    private readonly notices: BookingNoticeService,
    private readonly settings: ClientNotificationSettingsService,
    private readonly locations: SmsLocationService,
  ) {}

  /** Staff created it; an online booking tells the client at once (`BookingEventsSubscriber`). */
  @OnDomainEvent(BookingCreated)
  async onCreated(event: Message<typeof BookingCreated>): Promise<void> {
    if (event.actor.role === AuditActorRole.CLIENT) return;
    await this.sync(event, true, ({ booking, settings, at, sendAt }) =>
      createdNotice(
        { ...booking, status: event.data.status },
        settings.emailStaffCreated,
        at,
        sendAt,
      ),
    );
  }

  @OnDomainEvent(BookingRescheduled)
  async onRescheduled(
    event: Message<typeof BookingRescheduled>,
  ): Promise<void> {
    const { before, previousServicesTotal } = event.data;
    const byClient = event.actor.role === AuditActorRole.CLIENT;
    await this.sync(
      event,
      !byClient,
      ({ pending, booking, settings, at, sendAt }) =>
        byClient
          ? clientMovedNotice(pending)
          : staffMovedNotice(
              pending,
              {
                status: before.status,
                startAt: new Date(before.startAt),
                servicesTotal: new Prisma.Decimal(previousServicesTotal),
              },
              booking,
              settings.emailStaffRescheduled,
              at,
              sendAt,
            ),
    );
  }

  /** The client who cancelled is told at once; staff cancellations wait out the window. */
  @OnDomainEvent(BookingCancelled)
  async onCancelled(event: Message<typeof BookingCancelled>): Promise<void> {
    const { before } = event.data;
    const byClient = event.actor.role === AuditActorRole.CLIENT;
    await this.sync(
      event,
      !byClient,
      ({ pending, booking, settings, at, sendAt }) =>
        byClient
          ? null
          : staffCancelledNotice(
              pending,
              {
                ...booking,
                status: before.status,
                startAt: new Date(before.startAt),
              },
              settings.emailStaffCancelled,
              at,
              sendAt,
            ),
    );
  }

  @OnDomainEvent(BookingRestored)
  async onRestored(event: Message<typeof BookingRestored>): Promise<void> {
    const startAt = new Date(event.data.before.startAt);
    await this.sync(event, false, ({ pending }) =>
      restoredNotice(pending, startAt),
    );
  }

  /** Another status: a visit no longer active tells the client nothing. */
  @OnDomainEvent(BookingStatusChanged)
  async onStatusChanged(
    event: Message<typeof BookingStatusChanged>,
  ): Promise<void> {
    const active = NOTICE_ACTIVE_STATUSES.includes(event.data.to);
    await this.sync(event, false, ({ pending }) => (active ? pending : null));
  }

  @OnDomainEvent(BookingCompleted, BookingDeleted)
  async onClosed(
    event: DomainEventMessage<{ bookingId: string }>,
  ): Promise<void> {
    await this.sync(event, false, () => null);
  }

  /**
   * Under the booking's lock: reads the notice and the booking as they are now, works out the
   * next notice and writes the difference. A deleted booking loses its notice. A change that
   * cannot start a window (`opens` false) does nothing to a booking without a notice.
   */
  private async sync(
    event: DomainEventMessage<{ bookingId: string }>,
    opens: boolean,
    next: (change: BookingNoticeChange) => BookingNoticeState | null,
  ): Promise<void> {
    const { bookingId } = event.data;
    await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, event, CLIENT_BOOKING_NOTICE_QUEUE)))
        return;
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      const pending = await this.notices.find(bookingId, tx);
      if (!pending && !opens) return;
      const booking = await this.bookings.findForNotice(bookingId);
      if (!booking) {
        if (pending) await this.notices.remove(tx, bookingId);
        return;
      }
      const at = new Date(event.occurredAt);
      const [settings, { timezone }] = await Promise.all([
        this.settings.get(booking.locationId),
        this.locations.profile(booking.locationId),
      ]);
      await this.notices.save(
        tx,
        booking,
        pending,
        next({
          pending,
          booking,
          settings,
          at,
          sendAt: noticeSendAt(at, timezone),
        }),
      );
    });
  }
}
