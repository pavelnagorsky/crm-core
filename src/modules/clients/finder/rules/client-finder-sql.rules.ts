import { Prisma } from '@prisma/client';
import { phoneMatchSql } from '../../rules/client-list-sql.rules.js';
import {
  isPhoneSearchable,
  isPhoneTail,
  wholePhones,
} from '../../../../shared/phone/phone-search-patterns.js';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { prefixPattern } from '../../../../shared/utils/search-text.js';

/**
 * What the typed text finds: by letters the start of the first or the last name, by digits a phone. Nothing else is
 * looked at: the list search also reads notes, emails and ban reasons. A number the person may not see is found only
 * by its last four digits or whole, otherwise it could be guessed digit by digit. `known` - the person sees the number.
 */
export function clientFinderMatchSql(
  query: string,
  known: Prisma.Sql,
): Prisma.Sql {
  if (!regularExpressions.phoneLike.test(query)) return nameMatchSql(query);
  const digits = query.replace(regularExpressions.nonDigit, '');
  if (!digits) return Prisma.sql`FALSE`;
  const conditions = [
    Prisma.sql`c."phone" IN (${Prisma.join(wholePhones(digits))})`,
  ];
  if (isPhoneTail(digits))
    conditions.push(Prisma.sql`c."phone" LIKE ${`%${digits}`}`);
  if (isPhoneSearchable(digits))
    conditions.push(Prisma.sql`(${phoneMatchSql(digits)} AND ${known})`);
  return Prisma.sql`(${Prisma.join(conditions, ' OR ')})`;
}

/** Every typed word starts a word of the name, in any order; «е» finds «ё». */
function nameMatchSql(query: string): Prisma.Sql {
  const terms = query
    .replaceAll('-', ' ')
    .split(regularExpressions.whitespace)
    .filter(Boolean);
  if (!terms.length) return Prisma.sql`FALSE`;
  const name = Prisma.sql`translate(c."firstName" || ' ' || c."lastName", 'Ёё-', 'Ее ')`;
  return Prisma.sql`(${Prisma.join(
    terms.map((term) => {
      const start = prefixPattern(
        term.replaceAll('ё', 'е').replaceAll('Ё', 'Е'),
      );
      return Prisma.sql`(${name} ILIKE ${start} OR ${name} ILIKE ${`% ${start}`})`;
    }),
    ' AND ',
  )})`;
}
