import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, StaffEarning, StaffEarningType } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AdvisoryLock } from '../../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { PAYROLL_SYNC_KEY_PREFIX } from '../../constants/payroll-sync.constants.js';
import { CoveringPayrollPeriod } from '../../periods/interfaces/covering-payroll-period.interface.js';
import { LOCKED_PAYROLL_STATUSES } from '../../periods/utils/locked-period.js';

export type StaffEarningIdempotencyInput =
  /** `key`: the client idempotency key of the request. */
  | { kind: 'manual'; key: string }
  | { kind: 'shift'; shiftId: string }
  | { kind: 'salary'; periodId: string; staffId: string }
  | { kind: 'salaryPeriod'; periodId: string }
  | { kind: 'correction'; resultId: string; key: string }
  | {
      kind: 'sync';
      lineKey: string;
      staffId: string;
      /** The day the commission belongs to, YYYY-MM-DD. */
      originalOn: string;
      eventId: string;
    };

@Injectable()
export class StaffEarningWriterService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * 409 when the day is in an approved or paid period. The covering periods are held FOR SHARE until
   * the caller's transaction ends: an approval waits for the new row and moves it out (B8).
   */
  async assertDateUnlocked(
    locationId: string,
    earnedOn: Date,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const date = TimeUtils.dateOnlyStr(earnedOn);
    const periods = await tx.$queryRaw<CoveringPayrollPeriod[]>`
      SELECT "status", "endDate" FROM "PayrollPeriod"
      WHERE "locationId" = ${locationId} AND "startDate" <= ${date}::date AND "endDate" >= ${date}::date
      FOR SHARE`;
    if (periods.some((period) => LOCKED_PAYROLL_STATUSES.includes(period.status))) {
      throw new AppException(
        ErrorCode.STAFF_EARNING_DATE_LOCKED,
        HttpStatus.CONFLICT,
      );
    }
  }

  idempotencyKey(input: StaffEarningIdempotencyInput): string {
    switch (input.kind) {
      case 'manual':
        return `manual:${input.key}`;
      case 'shift':
        return `shift:${input.shiftId}:${StaffEarningType.HOURLY}`;
      case 'salary':
        return `salary:${input.periodId}:${input.staffId}`;
      case 'salaryPeriod':
        return `salary:${input.periodId}:`;
      case 'correction':
        return `correction:${input.resultId}:${input.key}`;
      case 'sync':
        return `${PAYROLL_SYNC_KEY_PREFIX}:${input.lineKey}:${input.staffId}:${input.originalOn}:${input.eventId}`;
    }
  }

  /**
   * The row a client key already made, or null for a new key. Takes the lock of the key first, so
   * two requests with one key run one after the other; the same key with another request (another
   * `requestHash`) is 409 STAFF_EARNING_IDEMPOTENCY_CONFLICT.
   */
  async keyed(
    tx: Prisma.TransactionClient,
    locationId: string,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<StaffEarning | null> {
    await AdvisoryLock.xact(tx, 'staff-earning', locationId, idempotencyKey);
    const stored = await tx.staffEarning.findUnique({
      where: { locationId_idempotencyKey: { locationId, idempotencyKey } },
    });
    if (stored && stored.requestHash !== requestHash)
      throw new AppException(
        ErrorCode.STAFF_EARNING_IDEMPOTENCY_CONFLICT,
        HttpStatus.CONFLICT,
      );
    return stored;
  }

  async insert(
    data: Prisma.StaffEarningUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffEarning> {
    const db = this.store(tx);
    // A caught uniqueness error still aborts a PostgreSQL transaction. A non-empty,
    // identity update lets Prisma use ON CONFLICT without changing the original earning.
    return db.staffEarning.upsert({
      where: {
        locationId_idempotencyKey: {
          locationId: data.locationId,
          idempotencyKey: data.idempotencyKey,
        },
      },
      create: data,
      update: { idempotencyKey: data.idempotencyKey },
    });
  }

  private store(tx?: Prisma.TransactionClient) {
    return tx ?? this.db;
  }
}
