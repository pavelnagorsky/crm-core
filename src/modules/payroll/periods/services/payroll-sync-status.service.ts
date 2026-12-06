import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { DomainEventsFacade } from '../../../domain-events/domain-events.facade.js';
import { PAYROLL_EARNINGS_QUEUE } from '../../constants/payroll-sync.constants.js';

/**
 * Commissions come from the payroll subscriber a moment after the change (docs/refactoring-plan.md,
 * D1). A period is calculated or approved only when nothing of its location is on the way to it:
 * otherwise 409 PAYROLL_SYNC_PENDING and the client retries in a second or two. An event the
 * subscriber gave up does not block: it is replayed automatically and its commission lands as a
 * correction (the period page lists it).
 */
@Injectable()
export class PayrollSyncStatusService {
  constructor(private readonly events: DomainEventsFacade) {}

  async assertSynced(locationId: string): Promise<void> {
    if (await this.events.pending(PAYROLL_EARNINGS_QUEUE, locationId))
      throw new AppException(ErrorCode.PAYROLL_SYNC_PENDING, HttpStatus.CONFLICT);
  }
}
