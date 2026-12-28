import {
  CallHandler,
  ExecutionContext,
  HttpStatus,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { from, mergeMap, Observable } from 'rxjs';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ACCEPTS_HISTORY_DATE } from '../../../shared/time/accepts-history-date.decorator.js';
import { runAt } from '../../../shared/time/action-clock.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import {
  HISTORY_AT_HEADER,
  HISTORY_RUN_HEADER,
} from '../constants/history-import.constants.js';
import { HistoryActorService } from '../services/history-actor.service.js';
import { HistoryImportsService } from '../services/history-imports.service.js';

/**
 * A usual cabinet request of a history import runs at the moment of its `x-history-at` header. The run of
 * `x-history-run` must be open for the business of the address, and the address must take the header
 * (`@AcceptsHistoryDate`): on any other it is refused, never quietly dropped.
 */
@Injectable()
export class HistoryClockInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly imports: HistoryImportsService,
    private readonly actors: HistoryActorService,
  ) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest<Request>();
    const at = request.headers[HISTORY_AT_HEADER];
    const runId = request.headers[HISTORY_RUN_HEADER];
    if (at === undefined && runId === undefined) return next.handle();
    const accepts = this.reflector.get<boolean | undefined>(
      ACCEPTS_HISTORY_DATE,
      context.getHandler(),
    );
    if (!accepts || typeof at !== 'string' || typeof runId !== 'string')
      throw new AppException(ErrorCode.HISTORY_DATE_NOT_ACCEPTED);
    return from(this.momentOf(request, at, runId)).pipe(
      // Nest binds the handler to the async context of this very call.
      mergeMap((moment) => runAt(moment, () => next.handle())),
    );
  }

  private async momentOf(
    { params }: Request,
    at: string,
    runId: string,
  ): Promise<Date> {
    const brandId = await this.imports.brandOfRun(runId);
    const { brandId: inPath, locationId } = params as Record<
      string,
      string | undefined
    >;
    const isOurs = locationId
      ? (await this.actors.locationIdsOf(brandId)).has(locationId)
      : inPath === brandId;
    if (!isOurs)
      throw new AppException(
        ErrorCode.HISTORY_IMPORT_NOT_OPEN,
        HttpStatus.CONFLICT,
      );
    const run = await this.imports.holdOpen(brandId, runId);
    const moment = new Date(at);
    this.imports.assertWritable(run, moment);
    return moment;
  }
}
