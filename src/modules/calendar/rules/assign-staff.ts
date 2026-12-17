import { StaffAssignmentCandidates } from '../interfaces/staff-assignment-candidates.interface.js';

/**
 * Finds a complete team, preserving candidate preference order where possible. Lines of one
 * stage get distinct staff; stages do not overlap in time, so each is matched on its own.
 */
export function assignStaff(
  items: readonly StaffAssignmentCandidates[],
): Map<string, string> | null {
  const stages = new Map<number, StaffAssignmentCandidates[]>();
  for (const item of items)
    stages.set(item.stage, [...(stages.get(item.stage) ?? []), item]);
  const team = new Map<string, string>();
  for (const stage of stages.values()) {
    const matched = matchStage(stage);
    if (!matched) return null;
    for (const [itemId, staffId] of matched) team.set(itemId, staffId);
  }
  return team;
}

/** Distinct staff for the lines of one stage, by augmenting paths. */
function matchStage(
  items: readonly StaffAssignmentCandidates[],
): Map<string, string> | null {
  if (items.some((item) => item.staffIds.length === 0)) return null;
  const ordered = [...items].sort(
    (a, b) => a.staffIds.length - b.staffIds.length,
  );
  const ownerByStaff = new Map<string, StaffAssignmentCandidates>();
  const place = (
    item: StaffAssignmentCandidates,
    visited: Set<string>,
  ): boolean => {
    for (const staffId of item.staffIds) {
      if (!visited.has(staffId) && !ownerByStaff.has(staffId)) {
        ownerByStaff.set(staffId, item);
        return true;
      }
    }
    for (const staffId of item.staffIds) {
      if (visited.has(staffId)) continue;
      visited.add(staffId);
      const owner = ownerByStaff.get(staffId);
      if (!owner || place(owner, visited)) {
        ownerByStaff.set(staffId, item);
        return true;
      }
    }
    return false;
  };
  for (const item of ordered) {
    if (!place(item, new Set())) return null;
  }
  return new Map(
    [...ownerByStaff].map(([staffId, item]) => [item.itemId, staffId]),
  );
}
