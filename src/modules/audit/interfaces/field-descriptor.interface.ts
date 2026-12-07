import type { FieldType } from '../utils/diff-fields.js';

export interface FieldDescriptor<T> {
  key: keyof T;
  type?: FieldType;
  /** Locale dictionary used to translate stored enum values, e.g. `staffStatus`. */
  i18n?: string;
  format?: (v: unknown) => string;
}
