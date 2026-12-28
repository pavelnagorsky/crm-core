import { Prisma } from '@prisma/client';
import { normalizeSearchText } from '../../../shared/utils/search-text.js';
import { userContactCondition } from '../../user/directory/queries/user-contact-condition.js';
import { PlatformUserFilter } from '../interfaces/platform-user-filter.interface.js';

/*
 * Read-only SQL over `"User" u` joined with the tables of other domains: the one exception to domain ownership
 * (crm-core CLAUDE.md). Deleted businesses and locations do not count.
 */

/** The person has a membership, of the given role when one is named. */
function membership(owner: boolean): Prisma.Sql {
  const role = owner ? Prisma.sql`AND m."role" = 'OWNER'` : Prisma.empty;
  return Prisma.sql`(
    EXISTS (
      SELECT 1 FROM "BrandMembership" m
      JOIN "Brand" b ON b."id" = m."brandId" AND b."deletedAt" IS NULL
      WHERE m."userId" = u."id" ${role}
    ) OR EXISTS (
      SELECT 1 FROM "LocationMembership" m
      JOIN "Location" l ON l."id" = m."locationId" AND l."deletedAt" IS NULL
      JOIN "Brand" b ON b."id" = l."brandId" AND b."deletedAt" IS NULL
      WHERE m."userId" = u."id" ${role}
    )
  )`;
}

/** `PlatformUserSegment` of a person: the same expression for the list and the tab numbers. */
export const SEGMENT_SQL = Prisma.sql`CASE
  WHEN ${membership(true)} THEN 'OWNER'
  WHEN ${membership(false)} THEN 'STAFF'
  ELSE 'NONE' END`;

/** The rule of `isInvited`: the accepted invitation is older than the account. */
export const INVITED_SQL = Prisma.sql`EXISTS (
  SELECT 1 FROM "AccessInvitation" i
  WHERE i."acceptedById" = u."id" AND i."createdAt" < u."createdAt"
)`;

/** «Откуда пришли»: an invited person came by the invitation, whatever the browser remembered. */
export const SIGN_UP_ORIGIN_SQL = Prisma.sql`CASE
  WHEN ${INVITED_SQL} THEN 'INVITED'
  ELSE coalesce(u."signUpSource"::text, 'NO_DATA') END`;

export const SIGN_UP_METHOD_SQL = Prisma.sql`coalesce(u."signUpMethod"::text, 'NO_DATA')`;

/** Has a place in one of the businesses and none in any other; deleted businesses are businesses too. */
function onlyInBrands(brandIds: string[]): Prisma.Sql {
  const brands = Prisma.sql`(
    SELECT m."brandId" FROM "BrandMembership" m WHERE m."userId" = u."id"
    UNION
    SELECT l."brandId" FROM "LocationMembership" m
    JOIN "Location" l ON l."id" = m."locationId" WHERE m."userId" = u."id"
  )`;
  return Prisma.sql`(EXISTS ${brands} AND NOT EXISTS (
    SELECT 1 FROM ${brands} own WHERE NOT (own."brandId" = ANY(${brandIds}::text[]))
  ))`;
}

/** The whole filter. */
export const whereSql = (filter: PlatformUserFilter): Prisma.Sql =>
  filter.segment
    ? Prisma.sql`${filterSql(filter)} AND ${SEGMENT_SQL} = ${filter.segment}`
    : filterSql(filter);

/** Everything of the filter but the segment, which the tabs count apart. */
export function filterSql(filter: PlatformUserFilter): Prisma.Sql {
  const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];
  const term = normalizeSearchText(filter.search ?? '');
  if (term) conditions.push(userContactCondition(term));
  if (filter.signUpMethod?.length)
    conditions.push(
      Prisma.sql`u."signUpMethod"::text IN (${Prisma.join(filter.signUpMethod)})`,
    );
  if (filter.signUpSource?.length)
    conditions.push(
      Prisma.sql`u."signUpSource"::text IN (${Prisma.join(filter.signUpSource)})`,
    );
  if (filter.emailConfirmed !== undefined)
    conditions.push(
      filter.emailConfirmed
        ? Prisma.sql`u."emailVerifiedAt" IS NOT NULL`
        : Prisma.sql`u."emailVerifiedAt" IS NULL`,
    );
  if (filter.invited !== undefined)
    conditions.push(
      filter.invited ? INVITED_SQL : Prisma.sql`NOT ${INVITED_SQL}`,
    );
  if (filter.admins !== undefined)
    conditions.push(
      filter.admins
        ? Prisma.sql`u."role" = 'ADMIN'`
        : Prisma.sql`u."role" <> 'ADMIN'`,
    );
  if (filter.createdFrom)
    conditions.push(
      Prisma.sql`u."createdAt" >= ${new Date(filter.createdFrom)}`,
    );
  if (filter.createdTo)
    conditions.push(Prisma.sql`u."createdAt" <= ${new Date(filter.createdTo)}`);
  if (filter.signUpOrigin !== undefined)
    conditions.push(Prisma.sql`${SIGN_UP_ORIGIN_SQL} = ${filter.signUpOrigin}`);
  if (filter.signUpMethodKey !== undefined)
    conditions.push(
      Prisma.sql`${SIGN_UP_METHOD_SQL} = ${filter.signUpMethodKey}`,
    );
  if (filter.exceptIds?.length)
    conditions.push(
      Prisma.sql`NOT (u."id" = ANY(${filter.exceptIds}::text[]))`,
    );
  if (filter.exceptOnlyInBrands?.length)
    conditions.push(Prisma.sql`NOT ${onlyInBrands(filter.exceptOnlyInBrands)}`);
  return Prisma.join(conditions, ' AND ');
}
