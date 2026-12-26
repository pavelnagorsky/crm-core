import { ConfigService } from '@nestjs/config';
import { AssistantRequest, AssistantRequestStatus } from '@prisma/client';
import { AiSettings } from '../../ai-allowance/services/ai-settings.service.js';
import { AiSpendingService } from '../../ai-allowance/services/ai-spending.service.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  ANSWER_TIMEOUT_MS,
  STOP_CHECK_MS,
} from '../constants/assistant-chat.constants.js';
import { AiModel } from '../../ai-model/ai-model.js';
import { AssistantTelegramService } from '../telegram/assistant-telegram.service.js';
import { AssistantDialogService } from './assistant-dialog.service.js';
import { AssistantRequestsService } from './assistant-requests.service.js';
import { AssistantWorkerService } from './assistant-worker.service.js';

type Run = Parameters<AssistantDialogService['answer']>[0];

const { DONE, STOPPED, FAILED } = AssistantRequestStatus;
const row = {
  id: 'r',
  brandId: 'b',
  userId: 'u',
  draftId: 7,
  text: 'Кто завтра?',
};
const answer = { text: 'Трое', choices: [], clarifies: false };

function setup(
  dialog: (run: Run) => Promise<unknown>,
  taken: Partial<AssistantRequest> | null = row,
) {
  const requests = {
    take: vi.fn().mockResolvedValue(taken),
    history: vi.fn().mockResolvedValue([]),
    shouldStop: vi.fn().mockResolvedValue(false),
    finish: vi.fn().mockResolvedValue(true),
  };
  const progress = { show: vi.fn(), end: vi.fn().mockResolvedValue(undefined) };
  const showProgress = vi.fn(() => progress);
  const offWork = vi.fn().mockResolvedValue(undefined);
  const spendings = { record: vi.fn().mockResolvedValue(undefined) };
  const service = new AssistantWorkerService(
    { boss: { offWork } } as unknown as JobQueueService,
    requests as unknown as AssistantRequestsService,
    { answer: dialog } as unknown as AssistantDialogService,
    { showProgress } as unknown as AssistantTelegramService,
    { name: 'm' } as AiModel,
    { enabled: true } as AiSettings,
    spendings as unknown as AiSpendingService,
    { get: () => ({ role: 'all' }) } as unknown as ConfigService,
  );
  return { service, requests, progress, showProgress, offWork, spendings };
}

/** Works until it is stopped. */
const endless = ({ signal }: Run) =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });

describe('AssistantWorkerService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('records the money whatever the end, and answers when it is not recorded', async () => {
    const { service, requests, spendings } = setup((run) => {
      run.spending.steps = 1;
      run.spending.cost = 0.2;
      return Promise.reject(new Error('no answer'));
    });
    spendings.record.mockRejectedValue(new Error('no database'));
    await service.process('r');
    expect(spendings.record).toHaveBeenCalledExactlyOnceWith(
      { brandId: 'b', feature: 'TEAM_ASSISTANT' },
      expect.objectContaining({ cost: 0.2 }),
    );
    expect(requests.finish.mock.calls[0][1]).toMatchObject({ status: FAILED });
  });

  it('writes the answer with what was spent', async () => {
    const { service, requests, progress } = setup((run) => {
      run.spending.steps = 2;
      run.onProgress('Смотрю записи...');
      return Promise.resolve(answer);
    });
    await service.process('r');
    expect(requests.finish).toHaveBeenCalledExactlyOnceWith(
      'r',
      { status: DONE, answer },
      { steps: 2, inputTokens: 0, outputTokens: 0, cost: 0, model: 'm' },
    );
    expect(progress.show).toHaveBeenCalledWith('Смотрю записи...');
    // Nothing may come over the answer.
    expect(progress.end.mock.invocationCallOrder[0]).toBeLessThan(
      requests.finish.mock.invocationCallOrder[0],
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does nothing with a request stopped before the start', async () => {
    const { service, requests, showProgress } = setup(endless, null);
    await service.process('r');
    expect(requests.finish).not.toHaveBeenCalled();
    expect(showProgress).not.toHaveBeenCalled();
  });

  it('stops in the middle', async () => {
    const { service, requests } = setup(endless);
    const work = service.process('r');
    await vi.advanceTimersByTimeAsync(STOP_CHECK_MS);
    expect(requests.finish).not.toHaveBeenCalled();
    requests.shouldStop.mockResolvedValue(true);
    await vi.advanceTimersByTimeAsync(STOP_CHECK_MS);
    await work;
    expect(requests.finish.mock.calls[0][1]).toEqual({ status: STOPPED });
  });

  it('at a deploy takes no more questions, ends its own at once and waits for it', async () => {
    const { service, requests, offWork } = setup(endless);
    void service.process('r');
    await vi.advanceTimersByTimeAsync(0);
    await service.beforeApplicationShutdown();
    expect(offWork.mock.invocationCallOrder[0]).toBeLessThan(
      requests.finish.mock.invocationCallOrder[0],
    );
    expect(requests.finish.mock.calls[0][1]).toEqual({
      status: FAILED,
      errorCode: 'RESTART',
    });
  });

  it('writes a failure, also when the history is not read', async () => {
    const { service, requests, progress } = setup(endless);
    requests.history.mockRejectedValue(new Error('db'));
    await service.process('r');
    expect(requests.finish.mock.calls[0][1]).toEqual({
      status: FAILED,
      errorCode: 'FAILED',
    });
    expect(progress.end).toHaveBeenCalledOnce();
  });

  it('gives up after a minute', async () => {
    const timeout = new AbortController();
    const spy = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(timeout.signal);
    const { service, requests } = setup(endless);
    const work = service.process('r');
    await vi.advanceTimersByTimeAsync(0);
    timeout.abort();
    await work;
    expect(spy).toHaveBeenCalledWith(ANSWER_TIMEOUT_MS);
    expect(requests.finish.mock.calls[0][1]).toEqual({
      status: FAILED,
      errorCode: 'TIMEOUT',
    });
    spy.mockRestore();
  });
});
