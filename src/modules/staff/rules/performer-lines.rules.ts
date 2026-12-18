import { StaffKind } from '@prisma/client';

/** The lines of a visit done by performers of one kind, in order: people for texts and reviews, resources for places. */
export function linesOfKind<T extends { staffKind: StaffKind }>(
  lines: readonly T[],
  kind: StaffKind,
): T[] {
  return lines.filter((line) => line.staffKind === kind);
}

/** Names of the performers of one kind, once each, in order of appearance; blank names are left out. */
export function performerNames(
  lines: readonly { staffName: string; staffKind: StaffKind }[],
  kind: StaffKind,
): string[] {
  return [
    ...new Set(
      linesOfKind(lines, kind)
        .map((line) => line.staffName.trim())
        .filter(Boolean),
    ),
  ];
}
