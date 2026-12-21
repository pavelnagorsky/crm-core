import { Prisma } from '@prisma/client';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { ClientBirthdayWindow } from '../enums/client-birthday-window.enum.js';
import { ClientSearchOrderBy } from '../enums/client-search-order-by.enum.js';
import { ClientSegment } from '../enums/client-segment.enum.js';
import {
  clientListAfterSql,
  clientListOrder,
  clientListOrderBySql,
  clientListWhereSql,
  clientSearchSql,
  clientSegmentSql,
} from './client-list-sql.rules.js';

const TODAY = '2026-12-08';

/** The SQL text with whitespace folded, for readable expectations. */
const text = (sql: Prisma.Sql) => sql.text.replace(/\s+/g, ' ').trim();

describe('clientSegmentSql', () => {
  it('checks the segments in the agreed order', () => {
    const sql = clientSegmentSql(TODAY);
    const order = ['NO_VISITS', 'GONE', 'NEW', 'SLEEPING', 'REGULAR', 'ONE_TIME'];
    const positions = order.map((segment) => sql.values.indexOf(segment));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(text(sql)).toContain('a."nextBookingAt" IS NULL AND a."goneFrom" <=');
    expect(text(sql)).toContain('a."nextBookingAt" IS NULL AND a."sleepingFrom" <=');
    expect(text(sql)).toContain('c."importedAt" IS NULL AND a."firstVisitDay" >');
    expect(sql.values).toContain(TODAY);
    expect(sql.values).toContain(30);
    expect(sql.values).toContain(3);
  });
});

describe('clientListWhereSql', () => {
  it('limits to the brand and nothing else by default', () => {
    const sql = clientListWhereSql('brand-1', {}, TODAY, null);
    expect(text(sql)).toMatch(/^c\."brandId" = \$1 AND EXISTS/);
    expect(sql.values).toEqual(['brand-1']);
  });

  it('filters ban, sources, masters and a segment', () => {
    const sql = clientListWhereSql(
      'brand-1',
      {
        banned: false,
        acquisitionSources: [TrafficSource.INSTAGRAM, TrafficSource.VK],
        segment: ClientSegment.SLEEPING,
      },
      TODAY,
      Prisma.sql`SELECT 'served'`,
    );
    expect(text(sql)).toContain('c."bannedAt" IS NULL');
    expect(text(sql)).toContain('c."acquisitionSource"::text IN ($2,$3)');
    expect(text(sql)).toContain(`c."id" IN (SELECT 'served')`);
    expect(sql.values.at(-1)).toBe(ClientSegment.SLEEPING);
  });

  it('takes birthdays of the window, a month by default', () => {
    const week = clientListWhereSql(
      'brand-1',
      {
        segment: ClientSegment.BIRTHDAYS,
        birthdayWindow: ClientBirthdayWindow.WEEK,
      },
      TODAY,
      null,
    );
    expect(text(week)).toContain('c."birthMonthDay" IN (');
    expect(week.values.slice(1)).toEqual([1208, 1209, 1210, 1211, 1212, 1213, 1214]);
    const month = clientListWhereSql(
      'brand-1',
      { segment: ClientSegment.BIRTHDAYS },
      TODAY,
      null,
    );
    expect(month.values.slice(1)).toHaveLength(30);
  });

  it('adds nothing for the ALL tab', () => {
    expect(
      clientListWhereSql('brand-1', { segment: ClientSegment.ALL }, TODAY, null)
        .values,
    ).toEqual(['brand-1']);
  });

  it('matches typed phone digits and ranks nothing without phone', () => {
    const sql = clientListWhereSql('brand-1', { phone: '8029233' }, TODAY, null);
    expect(sql.values).toEqual(['brand-1', '%8029233%', '+37529233%']);
  });
});

describe('clientSearchSql', () => {
  it('matches name, phone, email, notes, gender and ban reason', () => {
    const sql = clientSearchSql('анна');
    expect(text(sql)).toBe(
      '(c."firstName" ILIKE $1 OR c."lastName" ILIKE $2 OR c."phone" LIKE $3 OR c."email" ILIKE $4 OR c."notes" ILIKE $5 OR c."gender" ILIKE $6 OR c."banReason" ILIKE $7)',
    );
    expect(new Set(sql.values)).toEqual(new Set(['%анна%']));
  });

  it('matches first and last name words in any order', () => {
    const sql = clientSearchSql('Андреева   яна');
    expect(text(sql)).toContain(
      '((c."firstName" ILIKE $8 OR c."lastName" ILIKE $9) AND (c."firstName" ILIKE $10 OR c."lastName" ILIKE $11))',
    );
    expect(sql.values.slice(7)).toEqual([
      '%Андреева%',
      '%Андреева%',
      '%яна%',
      '%яна%',
    ]);
  });

  it('finds a formatted number by its digits', () => {
    expect(clientSearchSql('+375 (29) 233').values).toContain('%37529233%');
  });

  it('escapes LIKE wildcards typed by the user', () => {
    expect(clientSearchSql('50%_off').values[0]).toBe('%50\\%\\_off%');
  });
});

describe('client list order', () => {
  it('orders by creation, newest first, by default, then by id', () => {
    const order = clientListOrder({}, TODAY);
    expect(text(clientListOrderBySql(order, undefined))).toBe(
      'ORDER BY c."createdAt" DESC NULLS LAST, c."id" DESC',
    );
  });

  it('puts the numbers that start with the typed digits first', () => {
    const sql = clientListOrderBySql(clientListOrder({}, TODAY), '29233');
    expect(text(sql)).toMatch(/^ORDER BY \(CASE WHEN c\."phone" LIKE \$1/);
    expect(sql.values).toContain('+29233%');
    expect(sql.values).toContain('+37529233%');
  });

  it('keeps empty values last in both directions', () => {
    for (const orderDirection of [OrderDirection.ASC, OrderDirection.DESC]) {
      const sql = clientListOrderBySql(
        clientListOrder(
          { orderBy: ClientSearchOrderBy.SPEND, orderDirection },
          TODAY,
        ),
        undefined,
      );
      expect(text(sql)).toContain('s."total" ');
      expect(text(sql)).toContain('NULLS LAST');
    }
  });

  it('sorts birthdays from today on, next year after', () => {
    const order = clientListOrder(
      { orderBy: ClientSearchOrderBy.BIRTHDAY, orderDirection: OrderDirection.ASC },
      TODAY,
    );
    expect(text(order.key)).toContain('CASE WHEN c."birthMonthDay" >= $1::int');
    expect(order.key.values).toEqual([1208, 10_000]);
  });

  it('counts visits of clients without the read model as zero', () => {
    expect(
      text(clientListOrder({ orderBy: ClientSearchOrderBy.VISITS }, TODAY).key),
    ).toBe('COALESCE(a."visitsCount", 0)');
  });
});

describe('clientListAfterSql', () => {
  const order = clientListOrder(
    { orderBy: ClientSearchOrderBy.LAST_VISIT_AT, orderDirection: OrderDirection.DESC },
    TODAY,
  );

  it('continues after the cursor value, then by id, then the empty values', () => {
    const at = new Date('2026-11-01T10:00:00.000Z');
    const sql = clientListAfterSql(order, { id: 'c-5', sortKey: at });
    expect(text(sql)).toBe(
      `(a."lastVisitAt" < ($1::timestamptz AT TIME ZONE 'UTC') OR (a."lastVisitAt" = ($2::timestamptz AT TIME ZONE 'UTC') AND c."id" < $3) OR a."lastVisitAt" IS NULL)`,
    );
    expect(sql.values).toEqual([at, at, 'c-5']);
  });

  it('walks the empty values by id once there', () => {
    const sql = clientListAfterSql(order, { id: 'c-5', sortKey: null });
    expect(text(sql)).toBe('(a."lastVisitAt" IS NULL AND c."id" < $1)');
  });
});
