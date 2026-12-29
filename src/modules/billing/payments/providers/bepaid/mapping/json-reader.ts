export type JsonObject = Record<string, unknown>;

/** Answers of a stranger: every field may be missing or of another type. */
export const JsonReader = {
  object(value: unknown): JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as JsonObject)
      : {};
  },
  text(value: unknown): string | null {
    if (typeof value === 'number') return String(value);
    return typeof value === 'string' && value !== '' ? value : null;
  },
  /** Not negative. A string only in its plain form: no «1e3», spaces or hex. */
  integer(value: unknown): number | null {
    const number = typeof value === 'string' ? Number(value) : value;
    if (!Number.isSafeInteger(number) || (number as number) < 0) return null;
    return typeof value === 'string' && String(number) !== value
      ? null
      : (number as number);
  },
  date(value: unknown): Date | null {
    if (typeof value !== 'string') return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  },
  /** Null: not a JSON object, for example a page of a proxy. */
  parse(raw: string): JsonObject | null {
    try {
      const value: unknown = JSON.parse(raw);
      return typeof value === 'object' && value !== null
        ? JsonReader.object(value)
        : null;
    } catch {
      return null;
    }
  },
};
