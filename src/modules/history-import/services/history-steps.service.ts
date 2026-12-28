import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { HistoryImport } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { runAt } from '../../../shared/time/action-clock.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BookingChannelAttributionService } from '../../booking-channels/services/booking-channel-attribution.service.js';
import { BookingTrafficService } from '../../booking-traffic/services/booking-traffic.service.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { CancellationInitiator } from '../../bookings/enums/cancellation-initiator.enum.js';
import { HistoryStepStatus } from '../../bookings/enums/history-step-status.enum.js';
import { HistoryStepOutcome } from '../../bookings/interfaces/history-step-outcome.interface.js';
import { BookingHistoryImportService } from '../../bookings/services/write/booking-history-import.service.js';
import { HistoryBookStepDto } from '../dto/history-book-step.dto.js';
import { HistoryStepDto } from '../dto/history-step.dto.js';
import { HistoryStepsDto } from '../dto/history-steps.dto.js';
import { HistoryFinishStatus } from '../enums/history-finish-status.enum.js';
import { HistoryStepType } from '../enums/history-step-type.enum.js';
import { HistoryStepResult } from '../interfaces/history-step-result.interface.js';
import { HistoryActorService } from './history-actor.service.js';
import { HistoryImportsService } from './history-imports.service.js';

const FINISHED: Record<
  HistoryFinishStatus,
  BookingStatus.COMPLETED | BookingStatus.NO_SHOW
> = {
  [HistoryFinishStatus.COMPLETED]: BookingStatus.COMPLETED,
  [HistoryFinishStatus.NO_SHOW]: BookingStatus.NO_SHOW,
};

/** A batch of visit steps, one after another in the order of time, each an operation on its own clock. */
@Injectable()
export class HistoryStepsService {
  private readonly logger = new Logger(HistoryStepsService.name);

  constructor(
    private readonly imports: HistoryImportsService,
    private readonly actors: HistoryActorService,
    private readonly visits: BookingHistoryImportService,
    private readonly attribution: BookingChannelAttributionService,
    private readonly traffic: BookingTrafficService,
  ) {}

  /** One result per step: a refused one does not stop the others. */
  async run(
    brandId: string,
    { runId, steps }: HistoryStepsDto,
  ): Promise<HistoryStepResult[]> {
    const moments = steps.map((step) => Date.parse(step.at));
    if (moments.some((at, index) => index > 0 && at < moments[index - 1]))
      throw new AppException(ErrorCode.HISTORY_STEPS_OUT_OF_ORDER);
    const run = await this.imports.holdOpen(brandId, runId);
    const [actor, locationIds] = await Promise.all([
      this.actors.ownerOf(brandId),
      this.actors.locationIdsOf(brandId),
    ]);
    const results: HistoryStepResult[] = [];
    for (const step of steps)
      results.push(await this.runOne(run, step, actor, locationIds));
    return results;
  }

  private async runOne(
    run: HistoryImport,
    step: HistoryStepDto,
    actor: AuditActor,
    locationIds: ReadonlySet<string>,
  ): Promise<HistoryStepResult> {
    const { key } = step;
    try {
      const at = new Date(step.at);
      this.imports.assertWritable(run, at);
      if (!locationIds.has(step.locationId))
        throw new AppException(
          ErrorCode.BOOKING_BUSINESS_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      const outcome = await runAt(at, () => this.perform(step, actor));
      return { key, ...outcome, code: null, details: null };
    } catch (error) {
      const refused = {
        key,
        status: HistoryStepStatus.REFUSED,
        bookingId: null,
      };
      if (error instanceof AppException)
        return { ...refused, code: error.errorCode, details: error.payload };
      if (error instanceof HttpException)
        return {
          ...refused,
          code: HttpStatus[error.getStatus()],
          details: error.message,
        };
      this.logger.error(
        `history step failed: brandId=${run.brandId} key=${key} type=${step.type}`,
        error instanceof Error ? error.stack : String(error),
      );
      return { ...refused, code: 'INTERNAL_ERROR', details: null };
    }
  }

  private async perform(
    { type, locationId, key, book, finish, cancel }: HistoryStepDto,
    actor: AuditActor,
  ): Promise<HistoryStepOutcome> {
    switch (type) {
      case HistoryStepType.BOOK: {
        const { online, ...booking } = book!;
        return this.visits.book(
          locationId,
          { key, booking, online: await this.onlineSource(locationId, online) },
          actor,
        );
      }
      case HistoryStepType.FINISH:
        return this.visits.finish(
          locationId,
          {
            key,
            status: FINISHED[finish!.status],
            products: finish!.products ?? [],
            payment: finish!.payment ?? null,
          },
          actor,
        );
      case HistoryStepType.CANCEL:
        return this.visits.cancel(
          locationId,
          {
            key,
            online: cancel!.online === true,
            initiator: cancel!.initiator ?? CancellationInitiator.CLIENT,
            reason: cancel!.reason ?? null,
          },
          actor,
        );
    }
  }

  private async onlineSource(
    locationId: string,
    online: HistoryBookStepDto['online'],
  ) {
    if (!online) return null;
    return {
      attribution: await this.attribution.resolve(
        locationId,
        online.bookingPageId,
        undefined,
      ),
      traffic: this.traffic.classify(online),
    };
  }
}
