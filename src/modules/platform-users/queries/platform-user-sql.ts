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
  return Prisma.join(conditions, ' AND ');
}
