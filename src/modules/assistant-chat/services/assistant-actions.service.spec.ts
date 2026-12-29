import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { AssistantActionStatus } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { activeTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { ToolExecutor } from '../../assistant-tools/services/tool-executor.service.js';
import { AssistantTelegramService } from '../telegram/assistant-telegram.service.js';
import { AssistantActionsService } from './assistant-actions.service.js';
import { AssistantContextService } from './assistant-context.service.js';

const NOW = new Date('2026-12-22T10:00:00Z');
const { WAITING, RUNNING, DONE, FAILED, DROPPED } = AssistantActionStatus;

function setup(
  options: {
    found?: boolean;
    status?: AssistantActionStatus;
    expiresAt?: Date;
    taken?: boolean;
    result?: object;
    checked?: object;
    lost?: boolean;
  } = {},
) {
  const row = {
    id: 'a',
    requestId: 'r',
    tool: 'cancel_booking',
    input: { booking_id: 'b' },
    preview: {
      confirm: [
        { label: 'Клиент', input: { by_client: true } },
        { label: 'Салон', input: { by_client: false } },
      ],
    },
    status: options.status ?? WAITING,
    expiresAt: options.expiresAt ?? new Date('2026-12-22T10:10:00Z'),
    request: { userId: 'u', brandId: 'brand' },
  };
  const table = {
    findFirst: vi.fn().mockResolvedValue(options.found === false ? null : row),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    updateManyAndReturn: vi.fn(({ data }: { data: object }) =>
      Promise.resolve(options.taken === false ? [] : [{ ...row, ...data }]),
    ),
    create: vi.fn(),
    update: vi.fn(({ data }: { data: object }) =>
      Promise.resolve({ ...row, ...data }),
    ),
  };
  const tools = {
    execute: vi
      .fn()
      .mockResolvedValue(options.result ?? { text: 'ok', notice: 'Сообщим' }),
    preview: vi.fn().mockResolvedValue(options.checked),
  };
  const telegram = { redrawEnd: vi.fn() };
  const service = new AssistantActionsService(
    testDb({
      assistantAction: table,
      $transaction: (work: (tx: unknown) => unknown) =>
        work({ assistantAction: table }),
    }),
    {
      build: () =>
        options.lost
          ? Promise.reject(new Error('lost'))
          : Promise.resolve({ ctx: { callerId: 'chat:u' } }),
    } as unknown as AssistantContextService,
    tools as unknown as ToolExecutor,
    telegram as unknown as AssistantTelegramService,
  );
  return { service, table, tools, telegram };
}

describe('confirm', () => {
  it('does what the pressed button says, under the key of the action', async () => {
    const { service, tools } = setup();
    expect(await service.confirm('u', 'a', 1, NOW)).toMatchObject({
      status: DONE,
      result: 'Сообщим',
    });
    expect(tools.execute).toHaveBeenCalledExactlyOnceWith(
      'cancel_booking',
      { booking_id: 'b', by_client: false },
      { callerId: 'chat:u', idempotencyKey: 'a' },
    );
  });

  it('does nothing the second time or when it is too old', async () => {
    const { service, tools } = setup({ taken: false });
    await service.confirm('u', 'a', 0, NOW);
    expect(tools.execute).not.toHaveBeenCalled();
  });

  it('does what is stored at the start, not what was read before it', async () => {
    const { service, table, tools } = setup();
    const row = (await table.findFirst()) as object;
    table.updateManyAndReturn.mockResolvedValue([
      { ...row, input: { booking_id: 'renewed' } } as never,
    ]);
    await service.confirm('u', 'a', 0, NOW);
    expect(tools.execute.mock.calls[0][1]).toMatchObject({
      booking_id: 'renewed',
    });
  });

  it('keeps a refusal in the words for the person', async () => {
    const { service } = setup({
      result: {
        text: 'Занято. Возьмите start_at из списка.',
        forPerson: 'Занято.',
        isError: true,
      },
    });
    expect(await service.confirm('u', 'a', 0, NOW)).toMatchObject({
      status: FAILED,
      result: 'Занято.',
    });
  });

  it('takes only a fresh waiting one, and only after the rights are checked', async () => {
    const { service, table } = setup();
    await service.confirm('u', 'a', 0, NOW);
    expect(table.updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: 'a', status: WAITING, expiresAt: { gt: NOW } },
      data: { status: RUNNING, startedAt: NOW },
    });
    const lost = setup({ lost: true });
    await expect(lost.service.confirm('u', 'a', 0, NOW)).rejects.toThrow(
      'lost',
    );
    expect(lost.table.updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('leaves it running when it broke: it may have been done', async () => {
    const { service, table, tools } = setup();
    tools.execute.mockRejectedValue(new Error('db'));
    await expect(service.confirm('u', 'a', 0, NOW)).rejects.toThrow('db');
    expect(table.update).not.toHaveBeenCalled();
  });

  it('knows only own actions and their buttons', async () => {
    await expect(
      setup({ found: false }).service.confirm('u', 'a', 0, NOW),
    ).rejects.toThrow(NotFoundException);
    await expect(setup().service.confirm('u', 'a', 2, NOW)).rejects.toThrow(
      NotFoundException,
    );
  });
});

it('drop leaves everything as it is and takes the buttons away', async () => {
  const { service, table, tools, telegram } = setup();
  await service.drop('u', 'a');
  expect(table.updateMany).toHaveBeenCalledWith({
    where: { id: 'a', status: WAITING },
    data: { status: DROPPED },
  });
  expect(tools.execute).not.toHaveBeenCalled();
  expect(telegram.redrawEnd).toHaveBeenCalledExactlyOnceWith('r');
});

it('drop of an ended action draws nothing', async () => {
  const { service, table, telegram } = setup({ status: DONE });
  table.updateMany.mockResolvedValue({ count: 0 });
  await service.drop('u', 'a');
  expect(telegram.redrawEnd).not.toHaveBeenCalled();
});

describe('check', () => {
  const expiresAt = new Date('2026-12-22T09:00:00Z');

  it('gives an old action fresh buttons', async () => {
    const { service, table } = setup({
      expiresAt,
      checked: { preview: { confirm: [] }, input: {} },
    });
    await service.check('u', 'a', NOW);
    expect(table.updateMany.mock.calls[0][0]).toMatchObject({
      data: { expiresAt: new Date('2026-12-22T10:15:00Z') },
    });
  });

  it('or tells why it is not possible any more', async () => {
    const { service, table } = setup({
      expiresAt,
      checked: {
        refusal: { text: 'x', forPerson: 'Это время занято.', isError: true },
      },
    });
    await service.check('u', 'a', NOW);
    expect(table.updateMany.mock.calls[0][0]).toMatchObject({
      data: { status: FAILED, result: 'Это время занято.' },
    });
  });

  it('stays old when the check itself broke', async () => {
    const { service, table } = setup({
      expiresAt,
      checked: { refusal: { text: 'x', isError: true, errorCode: 'INTERNAL' } },
    });
    await expect(service.check('u', 'a', NOW)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(table.updateMany).not.toHaveBeenCalled();
  });

  it('leaves a running one', async () => {
    const { service, tools } = setup({ status: RUNNING, expiresAt });
    await service.check('u', 'a', NOW);
    expect(tools.preview).not.toHaveBeenCalled();
  });

  it('leaves a fresh one', async () => {
    const { service, table } = setup();
    await service.check('u', 'a', NOW);
    expect(table.updateMany).not.toHaveBeenCalled();
  });
});

it('eraseOld: deletes what was offered before the day', async () => {
  const { service, table } = setup();
  expect(await service.eraseOld(NOW)).toBe(2);
  expect(table.deleteMany).toHaveBeenCalledWith({
    where: { createdAt: { lt: NOW } },
  });
});

it('closeLost: ends what a restart cut off without asking to repeat it', async () => {
  const { service, table } = setup();
  await service.closeLost(NOW);
  expect(table.updateMany).toHaveBeenCalledWith({
    where: {
      status: RUNNING,
      startedAt: { lt: new Date('2026-12-22T09:59:00Z') },
    },
    data: {
      status: FAILED,
      result: expect.stringContaining('Проверьте в кабинете') as string,
    },
  });
});

describe('offer', () => {
  it('leaves one card with buttons: the earlier ones are dropped and drawn again', async () => {
    const { service, table, telegram } = setup();
    const tx = { assistantAction: table };
    let redrawnIn: unknown;
    telegram.redrawEnd.mockImplementation(async () => {
      redrawnIn = activeTransaction()?.client;
    });
    await inTransaction(tx, () =>
      service.offer(
        { id: 'new', userId: 'u' },
        { tool: 't', input: {}, preview: {} as never, rest: 'отменить Ольгу' },
        NOW,
      ),
    );
    expect(table.updateManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: WAITING, request: { userId: 'u' } },
        data: { status: DROPPED, rest: null },
      }),
    );
    expect(telegram.redrawEnd).toHaveBeenCalledWith('r');
    expect(redrawnIn).toBe(tx);
    expect(table.create.mock.calls[0][0]).toMatchObject({
      data: { requestId: 'new', rest: 'отменить Ольгу' },
    });
  });
});

it('choose: drops the waiting one and uses up its rest', async () => {
  const { service, table } = setup();
  await inTransaction({ assistantAction: table }, () =>
    service.choose('r', 'отменить Ольгу'),
  );
  expect(table.updateMany.mock.calls.map(([args]) => args as object)).toEqual([
    { where: { requestId: 'r', status: WAITING }, data: { status: DROPPED } },
    { where: { requestId: 'r', rest: 'отменить Ольгу' }, data: { rest: null } },
  ]);
});
