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
  integer(value: unknown): number | null {
    const number =
      typeof value === 'string' && value !== '' ? Number(value) : value;
    return Number.isSafeInteger(number) ? (number as number) : null;
  },
  date(value: unknown): Date | null {
    if (typeof value !== 'string') return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  },
  parse(raw: string): JsonObject {
    try {
      return JsonReader.object(JSON.parse(raw));
    } catch {
      return {};
    }
  },
};
