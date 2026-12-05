import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { PAYROLL_EARNINGS_QUEUE } from '../../constants/payroll-sync.constants.js';

/**
 * Commissions come from the payroll subscriber a moment after the change (docs/refactoring-plan.md,
 * D1). A period is calculated or approved only when nothing of its location is on the way: no event
 * of the location (or of its brand, for brand-level loyalty events) waits for the relay, and no job
 * of `payroll.earnings` for them waits or runs. Otherwise 409 PAYROLL_SYNC_PENDING: the client
 * retries in a second or two.
 */
@Injectable()
export class PayrollSyncStatusService {
  constructor(private readonly db: DatabaseService) {}

  async assertSynced(locationId: string): Promise<void> {
    if (await this.pending(locationId))
      throw new AppException(ErrorCode.PAYROLL_SYNC_PENDING, HttpStatus.CONFLICT);
  }

  async pending(locationId: string): Promise<boolean> {
    const location = await this.db.location.findUnique({
      where: { id: locationId },
      select: { brandId: true },
    });
    const brandId = location?.brandId ?? null;
    const events = await this.db.domainEvent.findFirst({
      where: {
        dispatchedAt: null,
        OR: [
          { locationId },
          ...(brandId ? [{ locationId: null, brandId }] : []),
        ],
      },
      select: { id: true },
    });
    if (events) return true;
    const jobs = await this.db.$queryRaw<{ pending: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pgboss.job
        WHERE name = ${PAYROLL_EARNINGS_QUEUE}
          AND state::text IN ('created', 'retry', 'active')
          AND (
            data->>'locationId' = ${locationId}
            OR (data->>'locationId' IS NULL AND data->>'brandId' = ${brandId})
          )
      ) AS pending`;
    return jobs[0]?.pending ?? false;
  }
}
