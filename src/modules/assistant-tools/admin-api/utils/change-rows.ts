import { isDeepStrictEqual } from 'node:util';

export interface ChangeRow {
  label: string;
  value: string;
}

type Fields = Record<string, unknown>;

/**
 * The data of a change for the card: every field that is sent and differs from what is there now. A list is saved as a
 * whole, so the card says what leaves it and what is added. Fields go by name: the call waits for the press in a `jsonb`
 * column, which puts them in an order of its own, and the card must come out the same.
 */
export function changeRows(sent: Fields, current: Fields | null): ChangeRow[] {
  return byName(sent).flatMap(([name, value]) =>
    current && name in current
      ? difference(name, current[name], value)
      : [{ label: name, value: valueText(value) }],
  );
}

function difference(
  label: string,
  before: unknown,
  after: unknown,
): ChangeRow[] {
  if (isDeepStrictEqual(before, after)) return [];
  if (Array.isArray(before) && Array.isArray(after))
    return [{ label, value: listChange(before, after) }];
  if (isFields(before) && isFields(after))
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .sort()
      .filter((name) => !isDeepStrictEqual(before[name], after[name]))
      .flatMap((name) =>
        difference(
          `${label}.${name}`,
          before[name] ?? null,
          after[name] ?? null,
        ),
      );
  return [{ label, value: `${valueText(before)} → ${valueText(after)}` }];
}

function listChange(before: unknown[], after: unknown[]): string {
  const missingIn = (list: unknown[]) => (item: unknown) =>
    !list.some((other) => isDeepStrictEqual(other, item));
  const removed = before.filter(missingIn(after));
  const added = after.filter(missingIn(before));
  if (!removed.length && !added.length)
    return `новый порядок: ${valueText(after)}`;
  return [
    removed.length && `убрать: ${valueText(removed)}`,
    added.length && `добавить: ${valueText(added)}`,
  ]
    .filter(Boolean)
    .join('. ');
}

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const byName = (fields: object): [string, unknown][] =>
  Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1));

/** Everything that is sent, nothing is shortened: the person decides by it. */
function valueText(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'пусто';
  if (typeof value === 'boolean') return value ? 'да' : 'нет';
  if (Array.isArray(value))
    return value.length ? value.map(valueText).join('; ') : 'пусто';
  if (typeof value === 'object')
    return byName(value)
      .map(([name, item]) => `${name}: ${valueText(item)}`)
      .join(', ');
  return String(value as string | number);
}
