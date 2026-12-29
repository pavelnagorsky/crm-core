import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { BookingVisitsService } from '../../bookings/visits/services/booking-visits.service.js';
import { LATE_TOLD_TIMES } from '../constants/booking-lateness.constants.js';
import { LateTold } from '../enums/late-told.enum.js';
import {
  BookingClientLate,
  BookingLateAnswered,
} from '../events/booking-lateness.events.js';
import { ClientLateness } from '../interfaces/client-lateness.interface.js';
import { LateBooking } from '../interfaces/late-booking.type.js';

/**
 * «Опаздываю» of a client and «Ждём» of the salon. The status of the booking does not change: the visit is as confirmed as
 * it was. Everything is about the start the client meant: once the visit is moved nobody is late.
 */
@Injectable()
export class BookingLatenessService {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: DomainEventPublisher,
    private readonly visits: BookingVisitsService,
  ) {}

  /** Other minutes ask the salon again, the same ones change nothing. */
  async tell(
    { id: bookingId, locationId, startAt }: LateBooking,
    { minutes, chatId }: { minutes: number; chatId: string },
    actor: AuditActor,
    now: Date,
  ): Promise<LateTold> {
    const subject = { type: AuditEntity.BOOKING, id: bookingId };
    return withTransactionRetry('client is late', () =>
      this.db.$transaction(async (tx) => {
        if (!(await this.visits.holdExpected(tx, { id: bookingId, startAt })))
          return LateTold.NOT_EXPECTED;
        await withSubjectLock(tx, subject);
        const told = await tx.bookingLateness.findUnique({
          where: { bookingId },
        });
        const before =
          told?.startAt.getTime() === startAt.getTime() ? told : null;
        if (before?.minutes === minutes) return LateTold.TOLD;
        const timesTold = (before?.timesTold ?? 0) + 1;
        if (timesTold > LATE_TOLD_TIMES) return LateTold.TOO_OFTEN;
        const data = {
          startAt,
          minutes,
          chatId,
          toldAt: now,
          timesTold,
          answeredAt: null,
          answeredByName: null,
        };
        await tx.bookingLateness.upsert({
          where: { bookingId },
          create: { bookingId, ...data },
          update: data,
        });
        await this.events.publish(tx, BookingClientLate, {
          locationId,
          actor,
          subject,
          data: { bookingId, minutes, startAt: startAt.toISOString() },
        });
        return LateTold.TOLD;
      }),
    );
  }

  /**
   * `minutes`: those the person has read on the card. False: somebody has answered before, or the client has said other
   * minutes since, or the visit was moved or closed.
   */
  async answer(
    { id: bookingId, locationId, startAt }: LateBooking,
    minutes: number,
    actor: AuditActor,
    now: Date,
  ): Promise<boolean> {
    const subject = { type: AuditEntity.BOOKING, id: bookingId };
    return withTransactionRetry('answer to a late client', () =>
      this.db.$transaction(async (tx) => {
        if (!(await this.visits.holdExpected(tx, { id: bookingId, startAt })))
          return false;
        await withSubjectLock(tx, subject);
        const [answered] = await tx.bookingLateness.updateManyAndReturn({
          where: { bookingId, startAt, minutes, answeredAt: null },
          data: { answeredAt: now, answeredByName: actor.name.slice(0, 200) },
          select: { chatId: true, minutes: true },
        });
        if (!answered) return false;
        await this.events.publish(tx, BookingLateAnswered, {
          locationId,
          actor,
          subject,
          data: { bookingId, ...answered },
        });
        return true;
      }),
    );
  }

  /** Null: nobody is late to the visit as it stands now. */
  async find({
    id: bookingId,
    startAt,
  }: Pick<LateBooking, 'id' | 'startAt'>): Promise<ClientLateness | null> {
    const told = await this.db.bookingLateness.findUnique({
      where: { bookingId, startAt },
    });
    return (
      told && {
        minutes: told.minutes,
        answer: told.answeredAt && {
          at: told.answeredAt,
          name: told.answeredByName,
        },
      }
    );
  }
}
