import { overlappingSessionIds } from './overlapping-sessions.rules.js';

const session = (id: string, staffId: string, start: string, end: string) => ({
  id,
  staffId,
  startAt: new Date(`2026-12-17T${start}:00Z`),
  endAt: new Date(`2026-12-17T${end}:00Z`),
});

describe('overlappingSessionIds', () => {
  it('finds every session that meets another one of the same staff member', () => {
    expect(
      overlappingSessionIds([
        session('short', 'anna', '10:30', '10:45'),
        session('long', 'anna', '09:00', '12:00'),
        session('late', 'anna', '11:00', '13:00'),
        session('next', 'anna', '13:00', '14:00'),
        session('other', 'boris', '10:00', '11:00'),
      ]),
    ).toEqual(new Set(['long', 'short', 'late']));
  });
});
