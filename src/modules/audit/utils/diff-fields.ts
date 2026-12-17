import { AuditFieldChange } from '../interfaces/audit-field-change.interface.js';
import { FieldDescriptor } from '../interfaces/field-descriptor.interface.js';

/**
 * `date`: a calendar day. `datetime`: an instant, shown on the location clock. `walltime`: a
 * location wall time stored without a zone (calendar blocks), shown as stored.
 */
export type FieldType = 'date' | 'datetime' | 'walltime';

/** A stored value as audit text; a descriptor's own `format` may fall back to it. */
export const defaultFormat = (v: unknown): string => {
  if (v == null) return '—';
  if (v instanceof Date) return v.toISOString();
  return String(v);
};

export function diffFields<T>(
  old: T,
  updated: T,
  fields: FieldDescriptor<T>[],
): AuditFieldChange[] {
  const changes: AuditFieldChange[] = [];
  for (const { key, format } of fields) {
    if (String(old[key] ?? '') !== String(updated[key] ?? '')) {
      const fmt = format ?? defaultFormat;
      changes.push({
        field: String(key),
        from: fmt(old[key]),
        to: fmt(updated[key]),
      });
    }
  }
  return changes;
}
