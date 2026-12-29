import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { HistoryImport } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { runAt } from '../../../shared/time/action-clock.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { DomainEventsFacade } from '../../domain-events/domain-events.facade.js';
import { DomainEventBacklog } from '../../domain-events/interfaces/domain-event-backlog.interface.js';
import { LoyaltyExpiryJob } from '../../loyalty-cabinet/jobs/loyalty-expiry.job.js';
import { BonusDailyService } from '../../loyalty-bonuses/services/bonus-daily.service.js';
import {
  DAY_MS,
  HISTORY_IMPORT_LOCK,
  HISTORY_IMPORT_OPEN_MS,
} from '../constants/history-import.constants.js';
import { OpenHistoryImportDto } from '../dto/open-history-import.dto.js';

/**
 * Which business is being filled with a past, by which run and up to what moment (crm-frontend
 * docs/demo-seeding-plan.md, 4.0-4.2). Owns `HistoryImport`. A run writes while `openUntil` has not passed; background
 * jobs skip the business until it is closed, however long that takes.
 */
@Injectable()
export class HistoryImportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: BookingsFacade,
    private readonly events: DomainEventsFacade,
    private readonly loyaltyExpiry: LoyaltyExpiryJob,
    private readonly bonusDaily: BonusDailyService,
  ) {}

  /**
   * 409 HISTORY_IMPORT_NOT_EMPTY for a business that works already and was never filled, HISTORY_IMPORT_RUNNING while
   * another run writes.
   */
  async open(
    brandId: string,
    dto: OpenHistoryImportDto,
    now = new Date(),
  ): Promise<HistoryImport> {
    const from = new Date(dto.from);
    if (from >= now) throw new AppException(ErrorCode.HISTORY_DATE_INVALID);
    return this.db.$transaction(async () => {
      await AdvisoryLock.xact(HISTORY_IMPORT_LOCK, brandId);
      const brand = await this.db.brand.findUnique({
        where: { id: brandId, ...ACTIVE_BRAND_WHERE },
        select: { historyImport: true },
      });
      if (!brand) throw new NotFoundException('Brand not found');
      const old = brand.historyImport;
      const run = {
        runId: randomUUID() as string,
        planVersion: dto.planVersion,
        openUntil: new Date(now.getTime() + HISTORY_IMPORT_OPEN_MS),
        closedAt: null,
      };
      if (!old) {
        if (await this.bookings.hasAny(brandId))
          throw new AppException(
            ErrorCode.HISTORY_IMPORT_NOT_EMPTY,
            HttpStatus.CONFLICT,
          );
        return this.db.historyImport.create({
          data: { brandId, startedFrom: from, filledTo: from, ...run },
        });
      }
      const isLive = !old.closedAt && old.openUntil > now;
      if (isLive && dto.runId !== old.runId)
        throw new AppException(
          ErrorCode.HISTORY_IMPORT_RUNNING,
          HttpStatus.CONFLICT,
          { openUntil: old.openUntil },
        );
      return this.db.historyImport.update({
        where: { brandId },
        data: {
          ...run,
          ...(isLive && { runId: old.runId }),
          ...(old.planVersion !== dto.planVersion && { isPlanChanged: true }),
        },
      });
    });
  }

  async find(brandId: string): Promise<HistoryImport> {
    const row = await this.db.historyImport.findUnique({ where: { brandId } });
    if (!row) throw new NotFoundException('The business was never filled');
    return row;
  }

  /** The business a run fills; 409 HISTORY_IMPORT_NOT_OPEN for an unknown run. */
  async brandOfRun(runId: string): Promise<string> {
    const row = await this.db.historyImport.findUnique({
      where: { runId },
      select: { brandId: true },
    });
    if (!row)
      throw new AppException(
        ErrorCode.HISTORY_IMPORT_NOT_OPEN,
        HttpStatus.CONFLICT,
      );
    return row.brandId;
  }

  backlog(brandId: string): Promise<DomainEventBacklog> {
    return this.events.brandBacklog(brandId);
  }

  /** The run may write now, and goes on for its full time from here; 409 HISTORY_IMPORT_NOT_OPEN otherwise. */
  async holdOpen(
    brandId: string,
    runId: string,
    now = new Date(),
  ): Promise<HistoryImport> {
    const [row] = await this.db.historyImport.updateManyAndReturn({
      where: {
        brandId,
        runId,
        closedAt: null,
        openUntil: { gt: now },
        brand: ACTIVE_BRAND_WHERE,
      },
      data: { openUntil: new Date(now.getTime() + HISTORY_IMPORT_OPEN_MS) },
    });
    if (!row)
      throw new AppException(
        ErrorCode.HISTORY_IMPORT_NOT_OPEN,
        HttpStatus.CONFLICT,
      );
    return row;
  }

  /** A moment the run may write at: not in the filled part and not in the future. */
  assertWritable(run: HistoryImport, at: Date, now = new Date()): void {
    if (Number.isNaN(at.getTime()) || at < run.filledTo || at > now)
      throw new AppException(
        ErrorCode.HISTORY_DATE_INVALID,
        HttpStatus.BAD_REQUEST,
        { filledTo: run.filledTo },
      );
  }

  /**
   * Everything up to `to` is filled. Abonements, certificates and bonuses expire on each of these days, as they would
   * have, and nothing earlier is accepted after. 409 HISTORY_EVENTS_PENDING while the accruals are behind.
   */
  async advance(
    brandId: string,
    runId: string,
    to: Date,
  ): Promise<HistoryImport> {
    const run = await this.holdOpen(brandId, runId);
    this.assertWritable(run, to);
    const backlog = await this.backlog(brandId);
    if (backlog.pending)
      throw new AppException(
        ErrorCode.HISTORY_EVENTS_PENDING,
        HttpStatus.CONFLICT,
        backlog,
      );
    for (
      let day = Math.min(run.filledTo.getTime() + DAY_MS, to.getTime());
      ;
      day = Math.min(day + DAY_MS, to.getTime())
    ) {
      const at = new Date(day);
      await runAt(at, async () => {
        await this.loyaltyExpiry.runOnce(at, brandId);
        await this.bonusDaily.runBrand(brandId, at);
      });
      if (day >= to.getTime()) break;
    }
    return this.db.historyImport.update({
      where: { brandId, runId },
      data: { filledTo: to },
    });
  }

  /** The history reaches now: background jobs take the business over. */
  async close(brandId: string, runId: string): Promise<void> {
    await this.advance(brandId, runId, new Date());
    await this.db.historyImport.update({
      where: { brandId, runId },
      data: { closedAt: new Date() },
    });
  }
}
