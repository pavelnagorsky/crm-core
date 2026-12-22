import { randomUUID } from 'node:crypto';

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

function value(v: unknown): unknown {
  return v instanceof Date ? v.getTime() : v;
}

function matchField(actual: unknown, condition: unknown): boolean {
  if (condition === null) return actual === null || actual === undefined;
  if (condition instanceof Date || typeof condition !== 'object')
    return value(actual) === value(condition);
  const ops = condition as Record<string, unknown>;
  if ('in' in ops) return (ops.in as unknown[]).includes(actual);
  if ('not' in ops)
    return ops.not === null
      ? actual !== null && actual !== undefined
      : actual !== ops.not;
  if (actual === null || actual === undefined) return false;
  const a = value(actual) as number;
  if ('gt' in ops && !(a > (value(ops.gt) as number))) return false;
  if ('lt' in ops && !(a < (value(ops.lt) as number))) return false;
  if ('lte' in ops && !(a <= (value(ops.lte) as number))) return false;
  return true;
}

export function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'OR')
      return (condition as Where[]).some((w) => matches(row, w));
    return matchField(row[key], condition);
  });
}

/** Just enough of Prisma for the OAuth services: their tables with conditional updates. */
export function createFakeOAuthDb() {
  const requests: Row[] = [];
  const connections: Row[] = [];
  const links: Row[] = [];
  const clients: Row[] = [];
  const withLocations = (row: Row): Row => ({
    ...row,
    locations: links
      .filter((link) => link.connectionId === row.id)
      .map((link) => ({ locationId: link.locationId })),
  });
  const table = (rows: Row[]) => ({
    count: vi.fn(
      async ({ where }: { where: Where }) =>
        rows.filter((r) => matches(r, where)).length,
    ),
    findUnique: vi.fn(
      async ({ where }: { where: Where }) =>
        rows.find((r) => matches(r, where)) ?? null,
    ),
    findFirst: vi.fn(
      async ({ where }: { where: Where }) =>
        rows.find((r) => matches(r, where)) ?? null,
    ),
    findMany: vi.fn(async ({ where }: { where: Where }) =>
      rows.filter((r) => matches(r, where)),
    ),
    updateMany: vi.fn(async ({ where, data }: { where: Where; data: Row }) => {
      const hit = rows.filter((r) => matches(r, where));
      for (const row of hit) Object.assign(row, data);
      return { count: hit.length };
    }),
    update: vi.fn(async ({ where, data }: { where: Where; data: Row }) => {
      const row = rows.find((r) => matches(r, where))!;
      return Object.assign(row, data);
    }),
    deleteMany: vi.fn(async ({ where }: { where: Where }) => {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--)
        if (matches(rows[i], where)) rows.splice(i, 1);
      return { count: before - rows.length };
    }),
  });
  const db = {
    requests,
    connections,
    links,
    clients,
    oAuthClient: table(clients),
    oAuthAuthorizationRequest: {
      ...table(requests),
      create: vi.fn(async ({ data }: { data: Row }) => {
        const row = {
          id: randomUUID(),
          userId: null,
          choice: null,
          codeHash: null,
          consumedAt: null,
          connectionId: null,
          createdAt: new Date(),
          ...data,
        };
        requests.push(row);
        return row;
      }),
    },
    aiConnection: {
      ...table(connections),
      // Rows with their location links, as `include: { locations }` gives them; no paging.
      findMany: vi.fn(async ({ where }: { where: Where }) =>
        connections.filter((r) => matches(r, where)).map(withLocations),
      ),
      findUnique: vi.fn(async ({ where }: { where: Where }) => {
        const row = connections.find((r) => matches(r, where));
        return row ? withLocations(row) : null;
      }),
      groupBy: vi.fn(async ({ by, where }: { by: string[]; where: Where }) => {
        const keys = new Set(
          connections
            .filter((r) => matches(r, where))
            .map((r) => by.map((key) => String(r[key])).join('|')),
        );
        return [...keys].map((key) => ({ key }));
      }),
      create: vi.fn(
        async ({ data }: { data: Row & { locations?: { create: Row[] } } }) => {
          const { locations, ...rest } = data;
          const row = {
            id: randomUUID(),
            previousRefreshTokenHash: null,
            lastUsedAt: null,
            revokedAt: null,
            ...rest,
          };
          connections.push(row);
          for (const link of locations?.create ?? [])
            links.push({ connectionId: row.id, ...link });
          return row;
        },
      ),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn(db),
    ),
  };
  return db;
}
