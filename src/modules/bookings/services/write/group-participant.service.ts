import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { ServiceCatalogFacade } from '../../../services/catalog/service-catalog.facade.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { UpdateBookingSeatsDto } from '../../dto/update-booking-seats.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { ParticipantMove } from '../../interfaces/participant-move.interface.js';
import { SessionParticipantBooking } from '../../interfaces/session-participant-booking.interface.js';
import {
  assertClientCanManageBooking,
  statusAfterClientMove,
} from '../../rules/booking-client.rules.js';
import { canHaveStatus } from '../../rules/booking-initial-status.rules.js';
import {
  assertSeatsAllowed,
  isSessionParticipant,
} from '../../rules/group-participant.rules.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { BookingRepricingService } from './booking-repricing.service.js';
import { BookingStatusStepWriter } from './booking-status-step.writer.js';
import { GroupSeatsService } from './group-seats.service.js';

/** Seats of a participant cannot change once the visit is cancelled or missed. */
const HELD_STATUSES: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
];

/**
 * What an edit of an ordinary visit does, for a participant of a group session: the session
 * decides the time and the staff member, so the booking changes its seats or its session
 * (docs/companies-groups-tech.md, 6.4).
 */
@Injectable()
export class GroupParticipantService {
  private readonly logger = new Logger(GroupParticipantService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly sessions: GroupSessionsFacade,
    private readonly seats: GroupSeatsService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly locations: LocationService,
    private readonly repricing: BookingRepricingService,
    private readonly write: BookingWriteLockService,
    private readonly orders: OrdersFacade,
    private readonly events: BookingEventsService,
    private readonly statusSteps: BookingStatusStepWriter,
  ) {}

  /** PUT bookings/:id/seats: the line is priced again for the new number, a custom price is reset. */
  async changeSeats(
    old: BookingWithItems,
    dto: Pick<UpdateBookingSeatsDto, 'seats' | 'allowOverbook'>,
    actor: AuditActor,
  ): Promise<BookingWithItems> {
    this.assertHeld(old);
    const { seats } = dto;
    if (seats === old.partySize) return old;
    if (seats > old.partySize) {
      const service = await this.catalog.findServiceById(
        old.locationId,
        old.items[0].serviceId,
      );
      assertSeatsAllowed(seats, service.seatsPerBooking, true);
    }
    const items = old.items.map((item) => ({
      ...item,
      people: seats,
      customPrice: null,
    }));
    const repricing = await this.repricing.plan(old, {}, items);
    const priceWrite = this.repricing.bookingWrite(repricing);
    return withTransactionRetry('booking.seats', () =>
      this.db.$transaction(
        async (tx) => {
          await this.repricing.holdLimits(tx, old, repricing);
          const session = await this.seats.lock(tx, old.groupSessionId);
          await this.seats.assertOpen(session, false);
          await this.seats.assertRoom(tx, session, {
            seats,
            held: old.partySize,
            allowOverbook: dto.allowOverbook === true,
          });
          await this.write.lockUnchangedBooking(tx, old);
          await tx.bookingItem.updateMany({
            where: { bookingId: old.id },
            data: { people: seats },
          });
          const updated = await tx.booking.update({
            where: { id: old.id },
            data: { partySize: seats, ...priceWrite },
            include: bookingWithItemsInclude,
          });
          await this.events.edited(tx, old, updated, actor);
          if (old.status === BookingStatus.COMPLETED)
            await this.orders.syncForBooking(tx, updated, actor);
          await this.orders.repriceBookingDrafts(updated, tx);
          return updated;
        },
        { maxWait: 5_000, timeout: 30_000 },
      ),
    );
  }

  /**
   * Staff (POST bookings/:id/move-to-session) or the guest by the link move the booking to another
   * session of the service. The price goes by the rules of any move: staff keep it, a guest gets
   * the one of the new time, checked against `expectedTotal`.
   */
  async moveToSession(
    old: BookingWithItems,
    move: ParticipantMove,
    actor: AuditActor,
  ): Promise<BookingWithItems> {
    this.assertHeld(old);
    const byClient = move.expectedTotal !== null;
    const location = await this.locations.getBookingSettings(old.locationId);
    if (byClient) assertClientCanManageBooking(old, location);
    const target = await this.sessions.forBooking(
      old.locationId,
      move.groupSessionId,
    );
    if (target.id === old.groupSessionId) return old;
    if (target.serviceId !== old.items[0].serviceId)
      throw new AppException(
        ErrorCode.GROUP_SESSION_OTHER_SERVICE,
        HttpStatus.CONFLICT,
      );
    if (!canHaveStatus(old.status as BookingStatus, target.startAt, new Date()))
      throw new AppException(
        ErrorCode.BOOKING_STATUS_BEFORE_START,
        HttpStatus.BAD_REQUEST,
      );
    await this.seats.assertOpen(target, byClient);
    const items = await this.seats.lineAt(old.items, target);
    const repricing =
      move.expectedTotal === null
        ? await this.repricing.plan(old, {}, items)
        : await this.repricing.planClientMove(old, items, move.expectedTotal);
    const priceWrite = this.repricing.bookingWrite(repricing);
    const status = byClient ? statusAfterClientMove(old, location) : null;
    const moved = await withTransactionRetry('booking.move-to-session', () =>
      this.db.$transaction(
        async (tx) => {
          await this.locations.lockActive(tx, old.locationId);
          await this.repricing.holdLimits(tx, old, repricing);
          const session = await this.seats.lockPrepared(tx, target, [
            old.groupSessionId,
          ]);
          await this.seats.assertOpen(session, byClient, tx);
          await this.seats.assertClientFree(
            tx,
            session.id,
            old.clientId,
            old.id,
          );
          await this.seats.assertRoom(tx, session, {
            seats: old.partySize,
            held: 0,
            allowOverbook: !byClient && move.allowOverbook,
          });
          await this.write.lockUnchangedBooking(tx, old);
          // The deadline may pass while the request waits for the locks.
          if (byClient) assertClientCanManageBooking(old, location);
          const schedule = await this.seats.placeLine(
            tx,
            old.id,
            items,
            session,
          );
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
            move.viaBot,
          );
          if (old.status === BookingStatus.COMPLETED)
            await this.orders.syncForBooking(tx, updated, actor);
          await this.orders.repriceBookingDrafts(updated, tx);
          return updated;
        },
        { maxWait: 5_000, timeout: 30_000 },
      ),
    );
    this.logger.log(
      `participant moved: id=${old.id} from=${old.groupSessionId} to=${target.id}`,
    );
    return moved;
  }

  private assertHeld(
    booking: BookingWithItems,
  ): asserts booking is SessionParticipantBooking {
    if (!isSessionParticipant(booking))
      throw new AppException(
        ErrorCode.BOOKING_NOT_IN_GROUP_SESSION,
        HttpStatus.CONFLICT,
      );
    if (!HELD_STATUSES.includes(booking.status as BookingStatus))
      throw new AppException(
        ErrorCode.BOOKING_REPRICE_COMPLETED,
        HttpStatus.BAD_REQUEST,
      );
  }
}
