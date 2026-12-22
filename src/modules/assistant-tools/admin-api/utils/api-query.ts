import { ApiQueryValue } from '../interfaces/api-query-value.interface.js';

/** URLSearchParams of a query object; a list repeats the key. */
export function apiQuery(
  query: Record<string, ApiQueryValue> = {},
): URLSearchParams {
  const result = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value])
      result.append(key, String(item));
  }
  return result;
}
