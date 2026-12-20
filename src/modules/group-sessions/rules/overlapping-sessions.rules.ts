import { HeldSession } from '../interfaces/held-session.interface.js';

/** Ids of the sessions that overlap another one of the same staff member. */
export function overlappingSessionIds(
  sessions: readonly Pick<
    HeldSession,
    'id' | 'staffId' | 'startAt' | 'endAt'
  >[],
): Set<string> {
  const result = new Set<string>();
  const longest = new Map<string, (typeof sessions)[number]>();
  const ordered = [...sessions].sort(
    (left, right) => left.startAt.getTime() - right.startAt.getTime(),
  );
  for (const session of ordered) {
    const previous = longest.get(session.staffId);
    if (previous && previous.endAt > session.startAt) {
      result.add(previous.id);
      result.add(session.id);
    }
    if (!previous || session.endAt > previous.endAt)
      longest.set(session.staffId, session);
  }
  return result;
}
