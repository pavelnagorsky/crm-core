import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { actionNow } from '../../../../shared/time/action-clock.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { BOOKING_STATUS_STEP_ACTOR_NAME_MAX } from '../../constants/booking-status-step.constants.js';

/**
 * Writes a step of the status path of a visit (P1) in the transaction of the operation that
 * changed the status. The path is the module's own data, so no subscriber is involved.
 */
@Injectable()
export class BookingStatusStepWriter {
  constructor(private readonly db: DatabaseService) {}

  async write(
    bookingId: string,
    status: `${BookingStatus}`,
    actor: AuditActor,
  ): Promise<void> {
    requireTransaction();
    const automatic = actor.role === AuditActorRole.SYSTEM;
    await this.db.bookingStatusStep.create({
      data: {
        bookingId,
        status,
        at: actionNow(),
        actorName: automatic
          ? null
          : actor.name.slice(0, BOOKING_STATUS_STEP_ACTOR_NAME_MAX) || null,
        actorRole: actor.role,
        automatic,
      },
    });
  }
}
