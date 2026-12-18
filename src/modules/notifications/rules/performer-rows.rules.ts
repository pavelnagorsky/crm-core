import { StaffKind } from '@prisma/client';
import { performerNames } from '../../staff/rules/performer-lines.rules.js';
import { PerformerRow } from '../interfaces/performer-row.interface.js';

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
    names: performerNames(lines, kind).join(', '),
  }));
}
