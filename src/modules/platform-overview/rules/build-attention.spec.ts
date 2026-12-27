import { PlatformAttentionReason as Reason } from '@prisma/client';
import { AttentionSignal } from '../interfaces/attention-signal.interface.js';
import { buildAttention } from './build-attention.js';

const NOW = new Date('2026-12-27T09:00:00Z');
const day = (offset: number) => new Date(NOW.getTime() + offset * 86_400_000);
const signal = (
  subjectId: string,
  reason: Reason,
  over: Partial<AttentionSignal> = {},
): AttentionSignal => ({
  reason,
  subjectId,
  business: null,
  user: null,
  marker: 'case-1',
  dueAt: NOW,
  ...over,
});
const snooze = (over: object = {}) => ({
  subjectId: 'a',
  reason: Reason.ACCESS_ENDING,
  marker: 'case-1',
  until: day(3),
  createdAt: NOW,
  ...over,
});

describe('buildAttention', () => {
  it('makes one line of a business: the most urgent reason, the others below', () => {
    const { today, watch } = buildAttention(
      [
        signal('a', Reason.QUIET),
        signal('a', Reason.ACCESS_ENDED),
        signal('a', Reason.PAYMENT_OVERDUE),
      ],
      [],
      NOW,
    );
    expect(today).toMatchObject([
      {
        reason: Reason.PAYMENT_OVERDUE,
        also: [Reason.ACCESS_ENDED, Reason.QUIET],
      },
    ]);
    expect(watch).toEqual([]);
  });

  it('takes the earliest of two equal reasons and does not repeat it', () => {
    const { today } = buildAttention(
      [
        signal('a', Reason.FOLLOW_UP, { marker: 'late', dueAt: day(0) }),
        signal('a', Reason.FOLLOW_UP, { marker: 'early', dueAt: day(-2) }),
      ],
      [],
      NOW,
    );
    expect(today).toMatchObject([{ marker: 'early', also: [] }]);
  });

  it('sorts by the date', () => {
    const { today } = buildAttention(
      [
        signal('b', Reason.ACCESS_ENDING, { dueAt: day(5) }),
        signal('a', Reason.ACCESS_ENDED, { dueAt: day(-5) }),
      ],
      [],
      NOW,
    );
    expect(today.map(({ subjectId }) => subjectId)).toEqual(['a', 'b']);
  });

  it('puts off one reason, not the business', () => {
    const board = buildAttention(
      [signal('a', Reason.ACCESS_ENDING), signal('a', Reason.QUIET)],
      [snooze()],
      NOW,
    );
    expect(board.today).toEqual([]);
    expect(board.watch).toMatchObject([{ reason: Reason.QUIET, also: [] }]);
    expect(board.snoozed).toMatchObject([
      { reason: Reason.ACCESS_ENDING, until: day(3) },
    ]);
  });

  it.each([
    ['a new case', { marker: 'case-0' }],
    ['a snooze that has ended', { until: NOW }],
    ['another business', { subjectId: 'b' }],
  ])('shows the reason again: %s', (_, over) => {
    const { today } = buildAttention(
      [signal('a', Reason.ACCESS_ENDING)],
      [snooze(over)],
      NOW,
    );
    expect(today).toHaveLength(1);
  });

  it('leaves only money and promises of a business that does not renew', () => {
    const business = { profile: { notRenewingAt: NOW } } as never;
    const { today, watch } = buildAttention(
      [
        signal('a', Reason.ACCESS_ENDED, { business }),
        signal('a', Reason.QUIET, { business }),
        signal('b', Reason.PAYMENT_REQUESTED, { business }),
        signal('c', Reason.FOLLOW_UP, { business }),
      ],
      [],
      NOW,
    );
    expect(today.map(({ subjectId }) => subjectId)).toEqual(['b', 'c']);
    expect(watch).toEqual([]);
  });
});
