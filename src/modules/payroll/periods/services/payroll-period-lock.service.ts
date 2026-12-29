import { HttpStatus, Injectable } from '@nestjs/common';
import { PayrollPeriod } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { PayrollPeriodVersion } from '../interfaces/payroll-period-version.interface.js';
import { AdvisoryLock } from '../../../../shared/database/transactions/advisory-lock.js';

@Injectable()
export class PayrollPeriodLockService {
  constructor(private readonly db: DatabaseService) {}

  async lockLocation(locationId: string): Promise<void> {
    // A row lock cannot protect a date range that has no period yet.
    await AdvisoryLock.xact('payroll-period', locationId);
  }

  async lockUnchangedPeriod(expected: PayrollPeriod): Promise<void> {
    requireTransaction();
    const rows = await this.db.$queryRaw<
      PayrollPeriodVersion[]
    >`SELECT "status", "updatedAt" FROM "PayrollPeriod" WHERE "id" = ${expected.id} FOR UPDATE`;
    if (!rows[0])
      throw new AppException(
        ErrorCode.PAYROLL_PERIOD_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    if (
      rows[0].status !== expected.status ||
      rows[0].updatedAt.getTime() !== expected.updatedAt.getTime()
    ) {
      throw new AppException(
        ErrorCode.PAYROLL_PERIOD_CONCURRENT_UPDATE,
        HttpStatus.CONFLICT,
      );
    }
  }
}
