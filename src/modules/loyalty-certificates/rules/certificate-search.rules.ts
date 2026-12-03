import { LoyaltyAccountStatus, LoyaltyAccountType, Prisma } from '@prisma/client';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { isPhoneSearchable, phoneSearchPatterns } from '../../../shared/phone/phone-search-patterns.js';
import { stableOrderBy } from '../../../shared/database/stable-order-by.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { CERTIFICATE_CODE_ALPHABET, CERTIFICATE_CODE_LENGTH, CERTIFICATE_EXPIRING_DAYS } from '../../loyalty/constants/loyalty.constants.js';
import { certificateToday } from '../../loyalty/rules/certificate-validity.rules.js';
import { CertificateOrderBy } from '../enums/certificate-order-by.enum.js';
import { CertificateStatusFilter } from '../enums/certificate-status-filter.enum.js';
import { CertificateFilter } from '../interfaces/certificate-filter.interface.js';

/** Shortest typed part of a code that is searched for: fewer characters match too much. */
const CODE_SEARCH_MIN_LENGTH = 3;
const SERIAL_SEARCH = /^№?\s*(\d{1,9})$/;

/**
 * Accounts that are «Истекает»: ACTIVE with the last day at most 14 days from today. Today is
 * counted in the zone of each account, so the filter is one branch per zone present.
 */
export function expiringWhere(
  timezones: readonly string[],
  now: Date,
): Prisma.LoyaltyAccountWhereInput {
  return {
    status: LoyaltyAccountStatus.ACTIVE,
    OR: timezones.length
      ? timezones.map((timezone) => ({
          timezone,
          validUntil: {
            lte: TimeUtils.dateOnly(
              TimeUtils.addDaysStr(
                certificateToday(now, timezone),
                CERTIFICATE_EXPIRING_DAYS,
              ),
            ),
          },
        }))
      : [{ id: { in: [] } }],
  };
}

/**
 * What the search box matches: the code (any case, with or without the hyphen, from 3
 * characters), the serial number, or the name or phone of the client of the certificate.
 */
export function certificateSearchConditions(
  search: string,
): Prisma.LoyaltyAccountWhereInput[] {
  const text = search.trim();
  if (!text) return [];
  const conditions: Prisma.LoyaltyAccountWhereInput[] = [];

  const code = text.toUpperCase().replace(/[\s-]+/g, '');
  if (
    code.length >= CODE_SEARCH_MIN_LENGTH &&
    code.length <= CERTIFICATE_CODE_LENGTH &&
    [...code].every((char) => CERTIFICATE_CODE_ALPHABET.includes(char))
  )
    conditions.push({
      code: code.length === CERTIFICATE_CODE_LENGTH ? code : { contains: code },
    });

  const serial = SERIAL_SEARCH.exec(text);
  if (serial) conditions.push({ serialNumber: Number(serial[1]) });

  const client: Prisma.ClientWhereInput[] = [
    { firstName: { contains: text, mode: 'insensitive' } },
    { lastName: { contains: text, mode: 'insensitive' } },
    { phone: { contains: text } },
  ];
  const terms = text.split(regularExpressions.whitespace).filter(Boolean);
  if (terms.length > 1)
    client.push({
      AND: terms.map((term) => ({
        OR: [
          { firstName: { contains: term, mode: 'insensitive' } },
          { lastName: { contains: term, mode: 'insensitive' } },
        ],
      })),
    });
  // A number typed with spaces or brackets still finds the stored "+375..." form.
  const digits = text.replace(regularExpressions.nonDigit, '');
  if (regularExpressions.phoneLike.test(text) && isPhoneSearchable(digits)) {
    const patterns = phoneSearchPatterns(digits);
    client.push(
      { phone: { contains: patterns.contains } },
      ...patterns.trunkPrefixes.map((prefix) => ({
        phone: { startsWith: prefix },
      })),
    );
  }
  conditions.push({ client: { OR: client } });
  return conditions;
}

/** The where of the list: the brand's certificates narrowed by the filter. */
export function certificateWhere(
  brandId: string,
  filter: CertificateFilter,
  now: Date,
  timezones: readonly string[],
): Prisma.LoyaltyAccountWhereInput {
  const and: Prisma.LoyaltyAccountWhereInput[] = [];
  if (filter.status === CertificateStatusFilter.EXPIRING)
    and.push(expiringWhere(timezones, now));
  else if (filter.status) and.push({ status: filter.status });
  if (filter.locationId) and.push({ soldLocationId: filter.locationId });
  if (filter.clientId) and.push({ clientId: filter.clientId });
  const search = filter.search ? certificateSearchConditions(filter.search) : [];
  if (search.length) and.push({ OR: search });
  return { brandId, type: LoyaltyAccountType.CERTIFICATE, AND: and };
}

/** Newest sale first unless asked otherwise; the id keeps pages stable. */
export function certificateOrderBy(
  filter: Pick<CertificateFilter, 'orderBy' | 'orderDirection'>,
): Prisma.LoyaltyAccountOrderByWithRelationInput[] {
  const direction = filter.orderDirection ?? OrderDirection.DESC;
  const field =
    filter.orderBy === CertificateOrderBy.VALID_UNTIL
      ? 'validUntil'
      : filter.orderBy === CertificateOrderBy.BALANCE
        ? 'balance'
        : 'issuedAt';
  return stableOrderBy<Prisma.LoyaltyAccountOrderByWithRelationInput>(
    { [field]: direction },
    direction,
  );
}
