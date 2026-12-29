import { SmsMessageKind } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { expectOrderIndependent } from '../../domain-events/testing/expect-order-independent.js';
import { GroupSeriesNoticeSender } from './group-series-notice-sender.subscriber.js';

const FROM = '2026-12-17T16:00:00.000Z';

const message = <D>(data: D, id = 'e1') => ({
  id,
  type: 'group-series',
  version: 1,
  occurredAt: FROM,
  brandId: 'br1',
  locationId: 'l1',
  actor: { name: 'Система', role: AuditActorRole.SYSTEM },
  subject: { type: 'GROUP_SERIES', id: 'sr1' },
  data,
});

function setup({
  wants = true,
  queue = vi.fn(),
}: { wants?: boolean; queue?: ReturnType<typeof vi.fn> } = {}) {
  const claimed = new Set<string>();
  const inbox = {
    claim: vi.fn(async ({ id }: { id: string }, consumer: string) => {
      const key = `${id}:${consumer}`;
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    }),
  };
  /** As the database: a failed transaction leaves no mark. */
  const db = {
    $transaction: vi.fn(async (run: (tx: unknown) => Promise<void>) => {
      const before = new Set(claimed);
      try {
        await run({});
      } catch (error) {
        claimed.clear();
        before.forEach((key) => claimed.add(key));
        throw error;
      }
    }),
  };
  const reader = {
    series: vi.fn().mockResolvedValue({ locationId: 'l1' }),
    client: vi.fn(async (id: string) => ({ id })),
    wantsNotices: vi.fn().mockResolvedValue(wants),
  };
  const sender = new GroupSeriesNoticeSender(
    testDb(db),
    inbox as never,
    reader as never,
    { queue } as never,
  );
  const told = () =>
    queue.mock.calls.map(([notice, client]) => `${notice.kind}:${client.id}`);
  /** The world before any event: nothing told, no marks. */
  const reset = () => {
    claimed.clear();
    queue.mockClear();
  };
  return { sender, queue, told, reset };
}

describe('GroupSeriesNoticeSender', () => {
  it('an enrollment is told once for the membership, whichever event says it', async () => {
    const { sender, told } = setup();
    const data = {
      seriesId: 'sr1',
      memberId: 'm1',
      clientId: 'c1',
      fromStartAt: FROM,
      notifyClient: true,
    };
    await sender.onEnrolled(message(data, 'e1') as never);
    await sender.onEnrolled(message(data, 'e1') as never);
    await sender.onEnrolled(message(data, 'e2') as never);
    expect(told()).toEqual([`${SmsMessageKind.SERIES_ENROLLED}:c1`]);
  });

  it('«Не уведомлять» at the enrollment: silent', async () => {
    const { sender, told } = setup();
    await sender.onEnrolled(
      message({
        seriesId: 'sr1',
        memberId: 'm1',
        clientId: 'c1',
        fromStartAt: FROM,
        notifyClient: false,
      }) as never,
    );
    expect(told()).toEqual([]);
  });

  it('a change goes to those who want messages, an end to everybody', async () => {
    const { sender, told } = setup({ wants: false });
    const data = { seriesId: 'sr1', fromStartAt: FROM, clientIds: ['c1'] };
    await sender.onChanged(message(data) as never);
    expect(told()).toEqual([]);
    await sender.onEnded(message({ ...data, reason: null }, 'e2') as never);
    expect(told()).toEqual([`${SmsMessageKind.SERIES_ENDED}:c1`]);
  });

  it('a client that fails holds nobody, the retry reaches only them', async () => {
    let broken = true;
    const queue = vi.fn(async (_notice: unknown, client: { id: string }) => {
      if (client.id === 'c1' && broken) throw new Error('db');
    });
    const { sender } = setup({ queue });
    const event = message({
      seriesId: 'sr1',
      fromStartAt: FROM,
      clientIds: ['c1', 'c2'],
      reason: null,
    });
    await expect(sender.onEnded(event as never)).rejects.toThrow(
      '1 clients are not told',
    );
    broken = false;
    queue.mockClear();
    await sender.onEnded(event as never);
    expect(queue.mock.calls.map(([, client]) => client.id)).toEqual(['c1']);
  });

  it('every event is told once whatever the order and the repeats', async () => {
    const { sender, told, reset } = setup();
    const series = { seriesId: 'sr1', fromStartAt: FROM };
    const changed = (id: string, clientIds: string[]) =>
      message({ ...series, clientIds }, id);
    const events = [
      {
        run: () =>
          sender.onEnrolled(
            message({
              ...series,
              memberId: 'm1',
              clientId: 'c3',
              notifyClient: true,
            }) as never,
          ),
      },
      { run: () => sender.onChanged(changed('e2', ['c1', 'c2']) as never) },
      { run: () => sender.onChanged(changed('e3', ['c1']) as never) },
      {
        run: () =>
          sender.onLeft(message({ ...series, clientId: 'c4' }, 'e4') as never),
      },
      {
        run: () =>
          sender.onEnded(
            message(
              { ...series, clientIds: ['c1', 'c2'], reason: 'Болезнь' },
              'e5',
            ) as never,
          ),
      },
    ];
    await expectOrderIndependent({
      events,
      arrange: () => {
        reset();
        return Promise.resolve();
      },
      deliver: (event) => event.run(),
      read: () => Promise.resolve(told().sort()),
    });
    expect(told().sort()).toEqual(
      [
        'SERIES_ENROLLED:c3',
        'SERIES_CHANGED:c1',
        'SERIES_CHANGED:c2',
        'SERIES_CHANGED:c1',
        'SERIES_LEFT:c4',
        'SERIES_ENDED:c1',
        'SERIES_ENDED:c2',
      ].sort(),
    );
  });
});
