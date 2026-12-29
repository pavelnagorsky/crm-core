import { StaffKind } from '@prisma/client';
import { DayBoard } from '../../calendar/interfaces/day-board.interface.js';
import { ClientInviteCandidate } from '../../clients/interfaces/client-invite-candidate.interface.js';
import { freeStaff, staffOf } from './invite-staff.js';

const column = (
  id: string,
  free: [string, string][],
  kind: StaffKind = StaffKind.PERSON,
) => ({ id, name: id, kind, free: free.map(([from, to]) => ({ from, to })) });

it('freeStaff: people with a window a visit fits into', () => {
  const board = {
    staff: [
      column('trainer', [['10:00', '20:00']]),
      column('olga', [
        ['10:00', '10:20'],
        ['12:00', '12:30'],
      ]),
      column('anna', [['10:00', '10:29']]),
      column('court', [['10:00', '20:00']], StaffKind.RESOURCE),
    ],
  } as unknown as DayBoard;
  expect(freeStaff(board, new Set(['trainer']))).toEqual([
    { id: 'olga', name: 'olga', free: [{ from: '12:00', to: '12:30' }] },
  ]);
});

it('staffOf: the favourite one, then the last one, never somebody else', () => {
  const free = ['olga', 'anna'].map((id) => ({ id, name: id, free: [] }));
  const of = (favouriteStaffId: string | null, lastStaffId: string | null) =>
    staffOf({ favouriteStaffId, lastStaffId } as ClientInviteCandidate, free)
      ?.id;
  expect(of('anna', 'olga')).toBe('anna');
  expect(of('ivan', 'olga')).toBe('olga');
  expect(of('ivan', null)).toBeUndefined();
});
