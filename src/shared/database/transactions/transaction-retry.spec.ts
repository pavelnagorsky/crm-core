import { Logger } from '@nestjs/common';
import { ambientClient } from './ambient-client.js';
import {
  TRANSACTION_ATTEMPTS,
  transactionConflictCode,
  withTransactionRetry,
} from './transaction-retry.js';

/** A raw query error as Prisma with the pg driver adapter throws it. */
function rawError(originalCode: string) {
  return Object.assign(new Error('Raw query failed'), {
    code: 'P2010',
    meta: {
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: { originalCode, kind: 'TransactionWriteConflict' },
      },
    },
  });
}

describe('transactionConflictCode', () => {
  it('reads a deadlock and a serialization failure of a raw query', () => {
    expect(transactionConflictCode(rawError('40P01'))).toBe('40P01');
    expect(transactionConflictCode(rawError('40001'))).toBe('40001');
  });

  it('reads P2034 of a model query and a bare driver adapter error', () => {
    expect(transactionConflictCode({ code: 'P2034' })).toBe('P2034');
    expect(
      transactionConflictCode({
        name: 'DriverAdapterError',
        cause: { originalCode: '40P01' },
      }),
    ).toBe('40P01');
  });

  it('ignores other errors', () => {
    expect(transactionConflictCode(rawError('23505'))).toBeNull();
    expect(transactionConflictCode({ code: 'P2002' })).toBeNull();
    expect(transactionConflictCode(new Error('boom'))).toBeNull();
    expect(transactionConflictCode(null)).toBeNull();
    expect(transactionConflictCode('40P01')).toBeNull();
  });
});

describe('withTransactionRetry', () => {
  const pause = vi.fn<(ms: number) => Promise<void>>(async () => undefined);
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    pause.mockClear();
    warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });

  afterEach(() => warn.mockRestore());

  it('runs once inside an open transaction: only the whole of it can be repeated', async () => {
    const failure = rawError('40P01');
    const run = vi.fn(() => Promise.reject(failure));
    const db = ambientClient({
      $transaction: (work: (tx: object) => Promise<unknown>) => work({}),
    });
    await expect(
      db.$transaction(() => withTransactionRetry('t', run, pause)),
    ).rejects.toBe(failure);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('returns the result of the first run without a pause', async () => {
    const run = vi.fn(async () => 'ok');
    await expect(withTransactionRetry('t', run, pause)).resolves.toBe('ok');
    expect(run).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('runs the transaction again after a deadlock and logs each retry', async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(rawError('40P01'))
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockResolvedValueOnce('ok');
    await expect(
      withTransactionRetry('booking.create', run, pause),
    ).resolves.toBe('ok');
    expect(run).toHaveBeenCalledTimes(3);
    expect(pause).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toContain(
      'label=booking.create code=40P01 attempt=2/3',
    );
    expect(warn.mock.calls[1][0]).toContain('code=P2034 attempt=3/3');
  });

  it('pauses a small random time that grows with the attempt', async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(rawError('40001'))
      .mockRejectedValueOnce(rawError('40001'))
      .mockResolvedValueOnce('ok');
    await withTransactionRetry('t', run, pause);
    const [first, second] = pause.mock.calls.map(([ms]) => ms);
    expect(first).toBeGreaterThanOrEqual(10);
    expect(first).toBeLessThanOrEqual(40);
    expect(second).toBeGreaterThanOrEqual(20);
    expect(second).toBeLessThanOrEqual(80);
  });

  it(`gives up after ${TRANSACTION_ATTEMPTS} runs with the last error`, async () => {
    const last = rawError('40P01');
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(rawError('40P01'))
      .mockRejectedValueOnce(rawError('40P01'))
      .mockRejectedValueOnce(last);
    await expect(withTransactionRetry('t', run, pause)).rejects.toBe(last);
    expect(run).toHaveBeenCalledTimes(TRANSACTION_ATTEMPTS);
  });

  it('never runs again on another error', async () => {
    const error = rawError('23505');
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(error);
    await expect(withTransactionRetry('t', run, pause)).rejects.toBe(error);
    expect(run).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();
  });
});
