import { KeysetField } from './interfaces/keyset-field.interface.js';

/**
 * Prisma `where` for the rows after `cursor` in `orderBy`: one-field entries ending in a unique
 * field (see `stableOrderBy`). Values come from the cursor as read, so a row changed or deleted
 * since does not break the walk. A nullable field must set `nulls` in its entry. Enum fields
 * cannot be compared in Prisma: pass their labels in Postgres order (`enumOrder`).
 */
export function keysetWhere<TWhere>(
  orderBy: readonly object[],
  cursor: object,
  enums: Readonly<Record<string, readonly string[]>> = {},
): TWhere {
  const values = cursor as Record<string, unknown>;
  const fields = orderBy.map(keysetField);
  const branches: object[] = [];
  fields.forEach((field, index) => {
    const value = valueOf(values, field);
    const after = afterValue(field, value, enums[field.name]);
    if (!after) return;
    const equal = fields
      .slice(0, index)
      .map((previous) => ({ [previous.name]: valueOf(values, previous) }));
    branches.push(equal.length ? { AND: [...equal, after] } : after);
  });
  return { OR: branches } as TWhere;
}

function keysetField(entry: object): KeysetField {
  const pairs = Object.entries(entry);
  if (pairs.length !== 1)
    throw new Error('Keyset orderBy entries hold one field each');
  const [name, order] = pairs[0] as [string, unknown];
  if (order === 'asc' || order === 'desc') {
    const descending = order === 'desc';
    // Postgres puts NULL last ascending and first descending.
    return { name, descending, nullsFirst: descending, nullable: false };
  }
  const { sort, nulls } = (order ?? {}) as { sort?: unknown; nulls?: unknown };
  if ((sort !== 'asc' && sort !== 'desc') || (nulls !== 'first' && nulls !== 'last'))
    throw new Error(`Unsupported keyset order of ${name}`);
  return {
    name,
    descending: sort === 'desc',
    nullsFirst: nulls === 'first',
    nullable: true,
  };
}

function valueOf(values: Record<string, unknown>, field: KeysetField): unknown {
  if (!(field.name in values))
    throw new Error(`Keyset cursor has no ${field.name}`);
  const value = values[field.name];
  if (value === null && !field.nullable)
    throw new Error(`Keyset field ${field.name} is NULL: set nulls in its order`);
  return value;
}

/** The rows that come after `value` by this field alone; null when none can. */
function afterValue(
  field: KeysetField,
  value: unknown,
  labels: readonly string[] | undefined,
): object | null {
  if (value === null) return field.nullsFirst ? { [field.name]: { not: null } } : null;
  const greater = labels
    ? { in: following(labels, value, field.descending) }
    : { [field.descending ? 'lt' : 'gt']: value };
  const after = { [field.name]: greater };
  return field.nullable && !field.nullsFirst
    ? { OR: [after, { [field.name]: null }] }
    : after;
}

function following(
  labels: readonly string[],
  value: unknown,
  descending: boolean,
): string[] {
  const index = labels.indexOf(String(value));
  if (index < 0) throw new Error(`Unknown enum value ${String(value)}`);
  return descending ? labels.slice(0, index) : labels.slice(index + 1);
}
