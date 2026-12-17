import { assignStaff } from './assign-staff.js';
import { normalizeStaffAssignments } from './normalize-staff-assignments.js';

describe('Complete staff assignment', () => {
  it('reassigns along an augmenting path when the first choices exhaust a constrained service', () => {
    const items = [
      { itemId: 'a', stage: 0, staffIds: ['x', 'y'] },
      { itemId: 'b', stage: 0, staffIds: ['x', 'z'] },
      { itemId: 'c', stage: 0, staffIds: ['x', 'z'] },
    ];
    const result = assignStaff(items)!;
    expect(result.get('a')).toBe('y');
    expect(new Set(result.values()).size).toBe(3);
    for (const item of items)
      expect(item.staffIds).toContain(result.get(item.itemId));
  });

  it('rejects ten services competing for nine staff without enumerating permutations', () => {
    const staffIds = Array.from({ length: 9 }, (_, index) => String(index));
    expect(
      assignStaff(
        Array.from({ length: 10 }, (_, index) => ({
          itemId: String(index),
          stage: 0,
          staffIds,
        })),
      ),
    ).toBeNull();
  });

  it('allows the same preferred master on sequential services', () => {
    expect([
      ...assignStaff(
        [
          { itemId: 'a', stage: 0, staffIds: ['x', 'y'] },
          { itemId: 'b', stage: 1, staffIds: ['x'] },
        ],
      )!.values(),
    ]).toEqual(['x', 'x']);
  });

  it('rejects ambiguous global and per-service choices, keeping legacy item overrides', () => {
    expect(() =>
      normalizeStaffAssignments(['a'], [0], 'x', [
        { serviceId: 'a', staffId: 'y' },
      ]),
    ).toThrow(
      expect.objectContaining({
        errorCode: 'BOOKING_STAFF_ASSIGNMENT_CONFLICT',
      }),
    );
    expect(() =>
      normalizeStaffAssignments(
        ['a'],
        [0],
        'x',
        [],
        [{ serviceId: 'a', staffId: 'y' }],
      ),
    ).not.toThrow();
  });
});
