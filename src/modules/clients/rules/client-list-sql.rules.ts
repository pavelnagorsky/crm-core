import { Prisma } from '@prisma/client';
import { activeBrandSql } from '../../../shared/database/fragments/active-business.sql.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import {
  isPhoneSearchable,
  phoneSearchPatterns,
} from '../../../shared/phone/phone-search-patterns.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { ClientActivitySegment } from '../enums/client-activity-segment.enum.js';
import { ClientBirthdayWindow } from '../enums/client-birthday-window.enum.js';
import { ClientSearchOrderBy } from '../enums/client-search-order-by.enum.js';
import { ClientSegment } from '../enums/client-segment.enum.js';
import { ClientListFilter } from '../interfaces/client-list-filter.interface.js';
import { ClientListOrder } from '../interfaces/client-list-order.interface.js';
import { birthdayWindowMonthDays } from './birth-month-day.rules.js';
import {
  NEW_WITHIN_DAYS,
  REGULAR_FROM_VISITS,
} from './client-segment.rules.js';

/*
 * SQL of the client list. Aliases: `c` - Client, `a` - its ClientActivity (LEFT JOIN, null until
 * the read model has the client), `s` - its ClientSpend in the requested currency (LEFT JOIN).
 */

/** Birthdays sort from `today` on: later this year first, then next year. */
const NEXT_YEAR_BIRTHDAY_SHIFT = 10_000;

/** The tables of the list. */
export function clientListFromSql(currency: string | undefined): Prisma.Sql {
  return Prisma.sql`
    FROM "Client" c
    LEFT JOIN "ClientActivity" a ON a."clientId" = c."id"
    LEFT JOIN "ClientSpend" s
      ON s."clientId" = c."id" AND s."currency" = ${currency ?? null}::varchar
  `;
}

/**
 * The one segment of the client on `today` (docs/ux-redesign-plan.md, R3), checked in the agreed
 * order: gone, new, sleeping, regular, one-time; without visits apart. New goes before sleeping: the
 * tab then counts the same clients as the NEW_CLIENTS tile. The list item, the tab
 * filter and the tab counts all take it from here.
 */
export function clientSegmentSql(today: string): Prisma.Sql {
  const day = Prisma.sql`${today}::date`;
  return Prisma.sql`(CASE
    WHEN COALESCE(a."visitsCount", 0) = 0 THEN ${ClientActivitySegment.NO_VISITS}::text
    WHEN a."nextBookingAt" IS NULL AND a."goneFrom" <= ${day} THEN ${ClientActivitySegment.GONE}::text
    WHEN c."importedAt" IS NULL AND a."firstVisitDay" > ${day} - ${NEW_WITHIN_DAYS}::int
      THEN ${ClientActivitySegment.NEW}::text
    WHEN a."nextBookingAt" IS NULL AND a."sleepingFrom" <= ${day} THEN ${ClientActivitySegment.SLEEPING}::text
    WHEN a."visitsCount" >= ${REGULAR_FROM_VISITS}::int THEN ${ClientActivitySegment.REGULAR}::text
    ELSE ${ClientActivitySegment.ONE_TIME}::text
  END)`;
}

/** Clients with a birthday in the window from `today`. */
export function birthdayWindowSql(
  today: string,
  window: ClientBirthdayWindow,
): Prisma.Sql {
  const monthDays = birthdayWindowMonthDays(today, window);
  return Prisma.sql`c."birthMonthDay" IN (${Prisma.join(
    monthDays.map((monthDay) => Prisma.sql`${monthDay}::int`),
  )})`;
}

/**
 * The conditions of the list: brand, search, phone, ban, sources, masters (`servedBy` - a query
 * of client ids) and the segment. `today` is required with a segment.
 */
export function clientListWhereSql(
  brandId: string,
  filter: ClientListFilter,
  today: string,
  servedBy: Prisma.Sql | null,
): Prisma.Sql {
  const conditions = [
    Prisma.sql`c."brandId" = ${brandId}`,
    activeBrandSql(Prisma.sql`c."brandId"`),
  ];
  const search = filter.search?.trim();
  if (search) conditions.push(clientSearchSql(search));
  if (filter.phone) conditions.push(phoneMatchSql(filter.phone));
  if (filter.banned === true) conditions.push(Prisma.sql`c."bannedAt" IS NOT NULL`);
  if (filter.banned === false) conditions.push(Prisma.sql`c."bannedAt" IS NULL`);
  if (filter.acquisitionSources?.length)
    conditions.push(
      Prisma.sql`c."acquisitionSource"::text IN (${Prisma.join(
        filter.acquisitionSources.map((source) => Prisma.sql`${source}`),
      )})`,
    );
  if (servedBy) conditions.push(Prisma.sql`c."id" IN (${servedBy})`);
  const segment = filter.segment ?? ClientSegment.ALL;
  if (segment === ClientSegment.BIRTHDAYS)
    conditions.push(
      birthdayWindowSql(
        today,
        filter.birthdayWindow ?? ClientBirthdayWindow.MONTH,
      ),
    );
  else if (segment !== ClientSegment.ALL)
    conditions.push(Prisma.sql`${clientSegmentSql(today)} = ${segment}::text`);
  return Prisma.join(conditions, ' AND ');
}

/**
 * Name, phone, email, notes, gender and ban reason contain the text; or every word of it is in
 * the first or the last name; or typed phone digits match the number.
 */
export function clientSearchSql(search: string): Prisma.Sql {
  const pattern = containsPattern(search);
  const conditions = [
    Prisma.sql`c."firstName" ILIKE ${pattern}`,
    Prisma.sql`c."lastName" ILIKE ${pattern}`,
    Prisma.sql`c."phone" LIKE ${pattern}`,
    Prisma.sql`c."email" ILIKE ${pattern}`,
    Prisma.sql`c."notes" ILIKE ${pattern}`,
    Prisma.sql`c."gender" ILIKE ${pattern}`,
    Prisma.sql`c."banReason" ILIKE ${pattern}`,
  ];
  const terms = search.split(regularExpressions.whitespace).filter(Boolean);
  if (terms.length > 1)
    conditions.push(
      Prisma.sql`(${Prisma.join(
        terms.map((term) => {
          const termPattern = containsPattern(term);
          return Prisma.sql`(c."firstName" ILIKE ${termPattern} OR c."lastName" ILIKE ${termPattern})`;
        }),
        ' AND ',
      )})`,
    );
  // A number typed with spaces or brackets still finds the stored "+375…" form.
  const digits = search.replace(regularExpressions.nonDigit, '');
  if (regularExpressions.phoneLike.test(search) && isPhoneSearchable(digits))
    conditions.push(phoneMatchSql(digits));
  return Prisma.sql`(${Prisma.join(conditions, ' OR ')})`;
}

/** The stored number contains the digits or starts with them after a trunk prefix. */
export function phoneMatchSql(digits: string): Prisma.Sql {
  const patterns = phoneSearchPatterns(digits);
  return Prisma.sql`(${Prisma.join(
    [
      Prisma.sql`c."phone" LIKE ${containsPattern(patterns.contains)}`,
      ...patterns.trunkPrefixes.map(
        (prefix) => Prisma.sql`c."phone" LIKE ${prefixPattern(prefix)}`,
      ),
    ],
    ' OR ',
  )})`;
}

/** 0 for numbers that start with the typed digits, 1 for the others: they go first. */
export function phoneRankSql(digits: string): Prisma.Sql {
  const prefixes = phoneSearchPatterns(digits).rankPrefixes;
  return Prisma.sql`(CASE WHEN ${Prisma.join(
    prefixes.map((prefix) => Prisma.sql`c."phone" LIKE ${prefixPattern(prefix)}`),
    ' OR ',
  )} THEN 0 ELSE 1 END)`;
}

/** The order column of the list; nullable columns put empty values last both ways. */
export function clientListOrder(
  filter: Pick<ClientListFilter, 'orderBy' | 'orderDirection'>,
  today: string,
): ClientListOrder {
  const descending =
    (filter.orderDirection ?? OrderDirection.DESC) === OrderDirection.DESC;
  switch (filter.orderBy ?? ClientSearchOrderBy.CREATED_AT) {
    case ClientSearchOrderBy.FIRST_NAME:
      return { key: Prisma.sql`c."firstName"`, kind: 'text', descending };
    case ClientSearchOrderBy.LAST_NAME:
      return { key: Prisma.sql`c."lastName"`, kind: 'text', descending };
    case ClientSearchOrderBy.CREATED_AT:
      return { key: Prisma.sql`c."createdAt"`, kind: 'timestamp', descending };
    case ClientSearchOrderBy.VISITS:
      return {
        key: Prisma.sql`COALESCE(a."visitsCount", 0)`,
        kind: 'int',
        descending,
      };
    case ClientSearchOrderBy.LAST_VISIT_AT:
      return { key: Prisma.sql`a."lastVisitAt"`, kind: 'timestamp', descending };
    case ClientSearchOrderBy.NEXT_BOOKING_AT:
      return { key: Prisma.sql`a."nextBookingAt"`, kind: 'timestamp', descending };
    case ClientSearchOrderBy.SPEND:
      return { key: Prisma.sql`s."total"`, kind: 'decimal', descending };
    case ClientSearchOrderBy.BIRTHDAY: {
      const todayMonthDay = Number(today.slice(5, 7)) * 100 + Number(today.slice(8, 10));
      return {
        key: Prisma.sql`(CASE WHEN c."birthMonthDay" >= ${todayMonthDay}::int
          THEN c."birthMonthDay"::int
          ELSE c."birthMonthDay"::int + ${NEXT_YEAR_BIRTHDAY_SHIFT}::int END)`,
        kind: 'int',
        descending,
      };
    }
  }
}

/** ORDER BY of the list: the typed phone first, then the column, then id. */
export function clientListOrderBySql(
  order: ClientListOrder,
  phone: string | undefined,
): Prisma.Sql {
  const direction = order.descending ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  return Prisma.sql`ORDER BY ${phone ? Prisma.sql`${phoneRankSql(phone)} ASC, ` : Prisma.empty}${order.key} ${direction} NULLS LAST, c."id" ${direction}`;
}

/** Rows after the cursor in the list order (without the phone rank), for the export walk. */
export function clientListAfterSql(
  order: ClientListOrder,
  after: { id: string; sortKey: unknown },
): Prisma.Sql {
  const later = order.descending ? Prisma.sql`<` : Prisma.sql`>`;
  const id = Prisma.sql`c."id" ${later} ${after.id}`;
  if (after.sortKey === null || after.sortKey === undefined)
    return Prisma.sql`(${order.key} IS NULL AND ${id})`;
  const value = sortValueSql(order, after.sortKey);
  return Prisma.sql`(${order.key} ${later} ${value}
    OR (${order.key} = ${value} AND ${id})
    OR ${order.key} IS NULL)`;
}

function sortValueSql(order: ClientListOrder, value: unknown): Prisma.Sql {
  switch (order.kind) {
    case 'timestamp':
      return Prisma.sql`(${value as Date}::timestamptz AT TIME ZONE 'UTC')`;
    case 'int':
      return Prisma.sql`${Number(value)}::int`;
    case 'decimal':
      return Prisma.sql`${String(value)}::numeric`;
    case 'text':
      return Prisma.sql`${String(value)}::text`;
  }
}

function containsPattern(text: string): string {
  return `%${escapeLike(text)}%`;
}

function prefixPattern(text: string): string {
  return `${escapeLike(text)}%`;
}

/** LIKE treats `%`, `_` and the backslash as special: typed ones match themselves. */
function escapeLike(text: string): string {
  return text.replace(regularExpressions.likeSpecialChars, '\\$&');
}
