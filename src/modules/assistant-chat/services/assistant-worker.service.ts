import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AiFeature,
  AssistantRequest,
  AssistantRequestStatus,
} from '@prisma/client';
import { Job } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { ensureQueue } from '../../../shared/queue/ensure-queue.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { AiSettings } from '../../ai-allowance/services/ai-settings.service.js';
import { AiSpendingService } from '../../ai-allowance/services/ai-spending.service.js';
import {
  ANSWER_TIMEOUT_MS,
  ASSISTANT_REQUEST_QUEUE,
  ASSISTANT_REQUEST_QUEUE_OPTIONS,
  ASSISTANT_WORKER_CONCURRENCY,
  ASSISTANT_WORKER_POLLING_SECONDS,
  STOP_CHECK_MS,
} from '../constants/assistant-chat.constants.js';
import { AssistantSpending } from '../interfaces/assistant-answer.interface.js';
import { AssistantOutcome } from '../interfaces/assistant-outcome.type.js';
import { AiModel } from '../model/ai-model.js';
import { AssistantTelegramService } from '../telegram/assistant-telegram.service.js';
import { AssistantDialogService } from './assistant-dialog.service.js';
import { AssistantRequestsService } from './assistant-requests.service.js';

/** Answers questions one job at a time each: shows the progress, listens to «stop», writes the end. */
@Injectable()
export class AssistantWorkerService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(AssistantWorkerService.name);
  private readonly worker: boolean;
  private readonly shutdown = new AbortController();
  private readonly running = new Set<Promise<void>>();

  constructor(
    private readonly jobQueue: JobQueueService,
    private readonly requests: AssistantRequestsService,
    private readonly dialog: AssistantDialogService,
    private readonly telegram: AssistantTelegramService,
    private readonly model: AiModel,
    private readonly settings: AiSettings,
    private readonly spendings: AiSpendingService,
    config: ConfigService,
  ) {
    this.worker = runsBackgroundWork(config.get<IAppConfig>('app')!.role);
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.settings.enabled) return;
    await this.jobQueue.onReady(async (boss) => {
      await ensureQueue(
        boss,
        ASSISTANT_REQUEST_QUEUE,
        ASSISTANT_REQUEST_QUEUE_OPTIONS,
      );
      if (!this.worker) return;
      await boss.work(
        ASSISTANT_REQUEST_QUEUE,
        {
          localConcurrency: ASSISTANT_WORKER_CONCURRENCY,
          pollingIntervalSeconds: ASSISTANT_WORKER_POLLING_SECONDS,
        },
        async ([job]: Job<{ requestId: string }>[]) =>
          this.process(job.data.requestId),
      );
      this.logger.log(`Assistant worker started: model=${this.model.name}`);
    });
  }

  /** A deploy: people get «try again» at once, not a silence until the cron. Before the queue and the database stop. */
  async beforeApplicationShutdown(): Promise<void> {
    // First no new questions: they stay in the queue for the worker that comes next.
    if (this.worker && this.settings.enabled)
      await this.jobQueue.boss
        .offWork(ASSISTANT_REQUEST_QUEUE, { wait: false })
        .catch((error: unknown) =>
          this.logger.warn(`assistant worker is not off: ${String(error)}`),
        );
    this.shutdown.abort();
    await Promise.allSettled(this.running);
  }

  async process(requestId: string): Promise<void> {
    const work = this.answer(requestId);
    this.running.add(work);
    try {
      await work;
    } finally {
      this.running.delete(work);
    }
  }

  private async answer(requestId: string): Promise<void> {
    const request = await this.requests.take(requestId);
    if (!request) return;
    const spending: AssistantSpending = {
      steps: 0,
      inputTokens: 0,
      outputTokens: 0,
      cost: 0,
    };
    const stop = this.listenToStop(request.id);
    const progress = this.telegram.showProgress(request);
    let outcome: AssistantOutcome;
    try {
      outcome = await this.outcome(
        request,
        spending,
        stop.signal,
        progress.show,
      );
    } finally {
      stop.end();
      await progress.end();
    }
    await this.spendings
      .record(
        { brandId: request.brandId, feature: AiFeature.TEAM_ASSISTANT },
        spending,
      )
      .catch((error: unknown) =>
        this.logger.error(
          `AI spending is not recorded: requestId=${request.id} error=${String(error)}`,
        ),
      );
    await this.requests.finish(
      request.id,
      stop.signal.aborted
        ? { status: AssistantRequestStatus.STOPPED }
        : outcome,
      { ...spending, model: this.model.name },
    );
  }

  private async outcome(
    request: AssistantRequest,
    spending: AssistantSpending,
    stop: AbortSignal,
    onProgress: (text: string) => void,
  ): Promise<AssistantOutcome> {
    const timeout = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
    try {
      const answer = await this.dialog.answer({
        request: { ...request, text: request.text ?? '' },
        history: await this.requests.history(request),
        spending,
        signal: AbortSignal.any([stop, timeout, this.shutdown.signal]),
        onProgress,
      });
      return { status: AssistantRequestStatus.DONE, answer };
    } catch (error) {
      const errorCode = timeout.aborted
        ? 'TIMEOUT'
        : this.shutdown.signal.aborted
          ? 'RESTART'
          : 'FAILED';
      if (!stop.aborted)
        this.logger.error(
          `assistant did not answer: requestId=${request.id} steps=${spending.steps} code=${errorCode} error=${error instanceof Error ? error.message : String(error)}`,
        );
      return { status: AssistantRequestStatus.FAILED, errorCode };
    }
  }

  private listenToStop(requestId: string) {
    const stop = new AbortController();
    const watch = setInterval(() => {
      this.requests
        .shouldStop(requestId)
        .then((should) => should && stop.abort())
        .catch((error: unknown) =>
          this.logger.warn(`assistant stop check failed: ${String(error)}`),
        );
    }, STOP_CHECK_MS);
    return { signal: stop.signal, end: () => clearInterval(watch) };
  }
}
