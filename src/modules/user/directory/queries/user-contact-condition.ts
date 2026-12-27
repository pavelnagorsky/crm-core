import { Prisma } from '@prisma/client';
import {
  containsPattern,
  phoneSearchNeedles,
} from '../../../../shared/utils/search-text.js';

/**
 * `"User" u` whose name, email or phone holds the term; the term is already normalized (`normalizeSearchText`).
 */
export function userContactCondition(term: string): Prisma.Sql {
  const pattern = containsPattern(term);
  const phones = phoneSearchNeedles(term).map(
    (digits) => Prisma.sql`OR u."phone" LIKE ${containsPattern(digits)}`,
  );
  return Prisma.sql`(
    translate(lower(concat_ws(' ', u."firstName", u."lastName")), 'ё', 'е') LIKE ${pattern}
    OR translate(lower(concat_ws(' ', u."lastName", u."firstName")), 'ё', 'е') LIKE ${pattern}
    OR lower(u."email") LIKE ${pattern}
    ${phones.length ? Prisma.join(phones, ' ') : Prisma.empty}
  )`;
}
