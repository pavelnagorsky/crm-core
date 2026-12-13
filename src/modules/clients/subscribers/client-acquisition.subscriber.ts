import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { ClientAcquisitionReadService } from '../../bookings/aggregates/services/client-acquisition-read.service.js';
import { BookingChange } from '../../bookings/enums/booking-change.enum.js';
import {
  BookingCreated,
  BookingDeleted,
  BookingRescheduled,
  BookingUpdated,
} from '../../bookings/events/booking.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { CLIENT_ACQUISITION_EVENTS_QUEUE } from '../constants/client-acquisition.constants.js';
import { ClientsService } from '../services/clients.service.js';

/** What of a booking edit moves the acquisition: the client of the booking or its source. */
const ACQUISITION_CHANGES: readonly BookingChange[] = [
  BookingChange.CLIENT,
  BookingChange.SOURCE,
];

/**
 * Keeps where clients came from (docs/refactoring-plan.md, D9): a client is acquired by the
 * earliest booking that is not deleted. A new, deleted or relinked booking, or a corrected source,
 * syncs the client it acquired and the client it belongs to now. A cancelled booking still
 * acquires its client.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_ACQUISITION_EVENTS_QUEUE)
export class ClientAcquisitionSubscriber {
  private readonly logger = new Logger(ClientAcquisitionSubscriber.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly bookings: ClientAcquisitionReadService,
  ) {}

  @OnDomainEvent(BookingCreated, BookingDeleted)
  async onBookingAddedOrRemoved(
    event: DomainEventMessage<{ bookingId: string }>,
  ): Promise<void> {
    await this.sync(event.data.bookingId);
  }

  @OnDomainEvent(BookingUpdated, BookingRescheduled)
  async onBookingEdited(
    event: DomainEventMessage<{ bookingId: string; changed: BookingChange[] }>,
  ): Promise<void> {
    if (!event.data.changed.some((change) => ACQUISITION_CHANGES.includes(change)))
      return;
    await this.sync(event.data.bookingId);
  }

  /**
   * The client the booking acquired loses it first (it may have moved or been deleted), then
   * the client the booking belongs to now is synced. Events of one booking run one at a time.
   */
  private async sync(bookingId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      const acquired = await this.clients.acquiredBy(bookingId, tx);
      const owner = await this.bookings.clientOf(bookingId, tx);
      const clientIds = [...new Set([acquired, owner])].filter(
        (id): id is string => id !== null,
      );
      for (const clientId of [...clientIds].sort())
        await withSubjectLock(tx, { type: AuditEntity.CLIENT, id: clientId });
      for (const clientId of clientIds) {
        const first = await this.bookings.firstBooking(clientId, tx);
        await this.clients.syncAcquisition(
          tx,
          clientId,
          first && {
            bookingId: first.id,
            source: first.trafficSource,
            detail: first.trafficSourceDetail,
            acquiredAt: first.createdAt,
            referredById: first.referredById,
          },
        );
      }
      this.logger.log(
        `acquisition synced: bookingId=${bookingId} clients=${clientIds.join(',') || '-'}`,
      );
    });
  }
}
