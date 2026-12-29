import { ClientInviteCandidate } from '../../clients/interfaces/client-invite-candidate.interface.js';
import { InviteReasonKind } from '../enums/invite-reason-kind.enum.js';
import { byInviteOrder, inviteReason } from './invite-reason.js';

const DAY = '2026-12-30';
const client = (
  lastVisitDay: string,
  visits: Partial<ClientInviteCandidate> = {},
) =>
  ({
    visitsCount: 1,
    avgIntervalDays: null,
    lastVisitDay,
    ...visits,
  }) as ClientInviteCandidate;
const rhythm = { visitsCount: 5, avgIntervalDays: 28 };

describe('inviteReason', () => {
  it('own rhythm wins over the term of the service', () => {
    expect(inviteReason(client('2026-12-02', rhythm), 60, DAY)).toEqual({
      kind: InviteReasonKind.USUAL,
      everyDays: 28,
      passedDays: 28,
    });
    expect(inviteReason(client('2026-12-03', rhythm), 20, DAY)).toBeNull();
  });

  it('two visits are no rhythm: the term of the service counts', () => {
    const twice = { visitsCount: 2, avgIntervalDays: 5 };
    expect(inviteReason(client('2026-12-09', twice), 21, DAY)).toEqual({
      kind: InviteReasonKind.SERVICE,
      everyDays: 21,
      passedDays: 21,
    });
    expect(inviteReason(client('2026-12-10', twice), 21, DAY)).toBeNull();
  });

  it('three visits in one day are no rhythm', () => {
    const once = { visitsCount: 3, avgIntervalDays: 0 };
    expect(inviteReason(client('2026-12-05', once), 21, DAY)).toMatchObject({
      kind: InviteReasonKind.SERVICE,
    });
  });

  it('without a term a month has to pass', () => {
    expect(inviteReason(client('2026-12-01'), null, DAY)).toBeNull();
    expect(inviteReason(client('2026-11-30'), null, DAY)).toMatchObject({
      kind: InviteReasonKind.LONG_AGO,
      everyDays: null,
    });
  });

  it('who comes every other day is not invited the next day', () => {
    const often = { visitsCount: 9, avgIntervalDays: 2 };
    expect(inviteReason(client('2026-12-26', often), null, DAY)).toBeNull();
    expect(inviteReason(client('2026-12-23', often), null, DAY)).toMatchObject({
      everyDays: 7,
    });
  });

  it('half a year away the rhythm says nothing any more', () => {
    expect(inviteReason(client('2026-06-01', rhythm), 30, DAY)).toMatchObject({
      kind: InviteReasonKind.LONG_AGO,
    });
  });
});

it('byInviteOrder: a term that has just come, no term, gone for half a year', () => {
  const reason = (everyDays: number | null, passedDays: number) => ({
    kind: everyDays ? InviteReasonKind.USUAL : InviteReasonKind.LONG_AGO,
    everyDays,
    passedDays,
  });
  const just = reason(28, 29);
  const late = reason(28, 90);
  const fresh = reason(null, 35);
  const older = reason(null, 100);
  const gone = reason(null, 200);
  expect([gone, older, late, fresh, just].sort(byInviteOrder)).toEqual([
    just,
    late,
    fresh,
    older,
    gone,
  ]);
});
