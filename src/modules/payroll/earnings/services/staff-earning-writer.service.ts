import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, StaffEarning, StaffEarningType } from '@prisma/client';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { PAYROLL_SYNC_KEY_PREFIX } from '../../constants/payroll-sync.constants.js';
import { lockedPeriodWhere } from '../../periods/utils/locked-period.js';

export type StaffEarningIdempotencyInput =
  | { kind: 'manual' }
  | { kind: 'shift'; shiftId: string }
  | { kind: 'salary'; periodId: string; staffId: string }
  | { kind: 'salaryPeriod'; periodId: string }
  | { kind: 'correction'; resultId: string }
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

  async assertDateUnlocked(
    locationId: string,
    earnedOn: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const locked = await this.store(tx).payrollPeriod.findFirst({
      where: lockedPeriodWhere(locationId, earnedOn),
      select: { id: true },
    });
    if (locked) {
      throw new AppException(
        ErrorCode.STAFF_EARNING_DATE_LOCKED,
        HttpStatus.CONFLICT,
      );
    }
  }

  idempotencyKey(input: StaffEarningIdempotencyInput): string {
    switch (input.kind) {
      case 'manual':
        return `manual:${randomUUID()}`;
      case 'shift':
        return `shift:${input.shiftId}:${StaffEarningType.HOURLY}`;
      case 'salary':
        return `salary:${input.periodId}:${input.staffId}`;
      case 'salaryPeriod':
        return `salary:${input.periodId}:`;
      case 'correction':
        return `correction:${input.resultId}:${randomUUID()}`;
      case 'sync':
        return `${PAYROLL_SYNC_KEY_PREFIX}:${input.lineKey}:${input.staffId}:${input.originalOn}:${input.eventId}`;
    }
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
