import { PlatformBusinessStage } from '@prisma/client';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import {
  normalizeSearchText,
  phoneSearchNeedles,
  taxIdSearchDigits,
} from '../../../shared/utils/search-text.js';
import { PlatformBusinessOrderBy } from '../enums/platform-business-order-by.enum.js';
import { PlatformContactKind } from '../enums/platform-contact-kind.enum.js';
import { PlatformBusinessCounts } from '../interfaces/platform-business-counts.interface.js';
import { PlatformBusinessFilter } from '../interfaces/platform-business-filter.interface.js';
import { PlatformBusinessRow } from '../interfaces/platform-business-row.interface.js';

const digits = (value: string) =>
  value.replace(regularExpressions.nonDigit, '');

/** By the name, the legal name, the owner, any phone, the email or the taxpayer number. */
export function matchesSearch(row: PlatformBusinessRow, text: string): boolean {
  const term = normalizeSearchText(text);
  if (!term) return true;
  const texts = [
    row.name,
    row.legalName,
    row.taxId,
    row.owner?.name,
    row.owner?.email,
    row.profile?.contactName,
  ];
  if (texts.some((value) => value && normalizeSearchText(value).includes(term)))
    return true;
  const taxId = taxIdSearchDigits(term);
  if (taxId && row.taxId && digits(row.taxId) === taxId) return true;
  const needles = phoneSearchNeedles(term);
  const phones = [
    row.owner?.phone,
    row.profile?.contactPhone,
    ...row.locations.map((location) => location.phone),
  ];
  return phones.some(
    (phone) =>
      phone && needles.some((needle) => digits(phone).includes(needle)),
  );
}

/** Everything but the stage: the tabs count with the same filters. */
export function matchesFilter(
  row: PlatformBusinessRow,
  filter: PlatformBusinessFilter,
): boolean {
  if (row.deletedAt && !filter.includeDeleted) return false;
  if (row.profile?.isTest && !filter.includeTest) return false;
  if (
    filter.businessType &&
    !(row.businessType && filter.businessType.includes(row.businessType))
  )
    return false;
  if (filter.city && !(row.city && filter.city.includes(row.city)))
    return false;
  if (
    filter.subscription &&
    !filter.subscription.includes(row.subscriptionMark)
  )
    return false;
  if (
    filter.noPhone &&
    row.contact &&
    row.contact.kind !== PlatformContactKind.OWNER_EMAIL
  )
    return false;
  if (filter.createdFrom && row.createdAt < new Date(filter.createdFrom))
    return false;
  if (filter.createdTo && row.createdAt > new Date(filter.createdTo))
    return false;
  return !filter.search || matchesSearch(row, filter.search);
}

export function countBusinesses(
  rows: readonly PlatformBusinessRow[],
  filter: PlatformBusinessFilter,
): PlatformBusinessCounts {
  const byStage: Record<PlatformBusinessStage, number> = {
    NOT_LAUNCHED: 0,
    STARTING: 0,
    WORKING: 0,
    QUIET: 0,
  };
  let all = 0;
  for (const row of rows) {
    if (!matchesFilter(row, filter)) continue;
    all += 1;
    byStage[row.stage] += 1;
  }
  const cities = new Set(rows.flatMap((row) => row.city ?? []));
  return {
    all,
    byStage,
    cities: [...cities].sort((a, b) => a.localeCompare(b, 'ru')),
  };
}

const orderValue: Record<
  PlatformBusinessOrderBy,
  (row: PlatformBusinessRow) => string | number | null
> = {
  [PlatformBusinessOrderBy.NAME]: (row) => row.name,
  [PlatformBusinessOrderBy.CREATED_AT]: (row) => row.createdAt.getTime(),
  [PlatformBusinessOrderBy.LAST_ACTIVITY_AT]: (row) =>
    row.activity?.lastActivityAt?.getTime() ?? null,
  [PlatformBusinessOrderBy.BOOKINGS_30]: (row) => row.activity?.bookings30 ?? 0,
  [PlatformBusinessOrderBy.ACCESS_ENDS_AT]: (row) =>
    row.subscription?.accessEndsAt.getTime() ?? null,
};

/** Rows without a value are last in both directions; equal ones go the newest first. */
export function sortBusinesses(
  rows: readonly PlatformBusinessRow[],
  orderBy = PlatformBusinessOrderBy.CREATED_AT,
  direction = OrderDirection.DESC,
): PlatformBusinessRow[] {
  const sign = direction === OrderDirection.ASC ? 1 : -1;
  const value = orderValue[orderBy];
  return [...rows].sort((a, b) => {
    const [left, right] = [value(a), value(b)];
    if (left !== right) {
      if (left === null) return 1;
      if (right === null) return -1;
      const diff =
        typeof left === 'string'
          ? left.localeCompare(right as string, 'ru')
          : left - (right as number);
      if (diff) return diff * sign;
    }
    return (
      b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id)
    );
  });
}
