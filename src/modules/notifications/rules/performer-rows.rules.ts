import { StaffKind } from '@prisma/client';
import { PerformerRow } from '../interfaces/performer-row.interface.js';

/** Names once each, in order of appearance. */
export function uniqueNames(names: readonly string[]): string[] {
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))];
}

/**
 * The details rows of a booking, one per kind of performer in order of appearance: people under
 * the word for people, resources under the word for resources.
 */
export function performerRows(
  lines: readonly { staffName: string; staffKind: StaffKind }[],
  labels: Record<StaffKind, string>,
): PerformerRow[] {
  const kinds = [...new Set(lines.map((line) => line.staffKind))];
  return kinds.map((kind) => ({
    label: labels[kind],
    names: uniqueNames(
      lines.filter((line) => line.staffKind === kind).map((line) => line.staffName),
    ).join(', '),
  }));
}

/** Names of the people of a booking: reviews and SMS speak only about them. */
export function personNames(
  lines: readonly { staffName: string; staffKind: StaffKind }[],
): string[] {
  return uniqueNames(
    lines
      .filter((line) => line.staffKind === StaffKind.PERSON)
      .map((line) => line.staffName),
  );
}
