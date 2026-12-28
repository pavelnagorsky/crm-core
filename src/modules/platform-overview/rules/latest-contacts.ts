import { LastContact } from '../interfaces/last-contact.interface.js';

/** The latest of the contacts with each subject. */
export function latestContacts(
  contacts: readonly (LastContact & { subjectId: string })[],
): Map<string, LastContact> {
  const latest = new Map<string, LastContact>();
  for (const { subjectId, kind, at } of contacts) {
    const known = latest.get(subjectId);
    if (!known || known.at < at) latest.set(subjectId, { kind, at });
  }
  return latest;
}
