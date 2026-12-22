import {
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  Prisma,
} from '@prisma/client';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { stableOrderBy } from '../../../shared/database/pagination/stable-order-by.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { certificateSearchConditions } from '../../loyalty-certificates/rules/certificate-search.rules.js';
import { expiringWhere } from '../../loyalty/rules/loyalty-expiring.rules.js';
import { certificateToday } from '../../loyalty/rules/certificate-validity.rules.js';
import { AbonementOrderBy } from '../enums/abonement-order-by.enum.js';
import { AbonementStatusFilter } from '../enums/abonement-status-filter.enum.js';
import { AbonementFilter } from '../interfaces/abonement-filter.interface.js';

/** ACTIVE abonements with a freeze over today in their zone; one branch per zone present. */
export function frozenWhere(
  timezones: readonly string[],
  now: Date,
): Prisma.LoyaltyAccountWhereInput {
  return {
    status: LoyaltyAccountStatus.ACTIVE,
    OR: timezones.length
      ? timezones.map((timezone) => {
          const today = TimeUtils.dateOnly(certificateToday(now, timezone));
          return {
            timezone,
            freezes: {
              some: {
                days: { gt: 0 },
                startDate: { lte: today },
                endDate: { gte: today },
              },
            },
          };
        })
      : [{ id: { in: [] } }],
  };
}

/** ACTIVE abonements whose term has not started. */
export const NOT_STARTED_WHERE: Prisma.LoyaltyAccountWhereInput = {
  status: LoyaltyAccountStatus.ACTIVE,
  abonement: { validFrom: null },
};

/**
 * The where of the list: the brand's abonements narrowed by the filter. Search: the number, the
 * name or phone of the client (the certificate search, which finds no code on an abonement).
 */
export function abonementWhere(
  brandId: string,
  filter: AbonementFilter,
  now: Date,
  timezones: readonly string[],
): Prisma.LoyaltyAccountWhereInput {
  const and: Prisma.LoyaltyAccountWhereInput[] = [];
  switch (filter.status) {
    case undefined:
      break;
    case AbonementStatusFilter.EXPIRING:
      and.push(expiringWhere(timezones, now));
      break;
    case AbonementStatusFilter.NOT_STARTED:
      and.push(NOT_STARTED_WHERE);
      break;
    case AbonementStatusFilter.FROZEN:
      and.push(frozenWhere(timezones, now));
      break;
    default:
      and.push({ status: filter.status });
  }
  if (filter.templateId)
    and.push({ abonement: { templateId: filter.templateId } });
  if (filter.locationId) and.push({ soldLocationId: filter.locationId });
  if (filter.clientId) and.push({ clientId: filter.clientId });
  const search = filter.search
    ? certificateSearchConditions(filter.search)
    : [];
  if (search.length) and.push({ OR: search });
  return { brandId, type: LoyaltyAccountType.ABONEMENT, AND: and };
}

/** The derived status filters count «today» in the zone of each account. */
export function needsTimezones(filter: AbonementFilter): boolean {
  return (
    filter.status === AbonementStatusFilter.EXPIRING ||
    filter.status === AbonementStatusFilter.FROZEN
  );
}

/** Newest sale first unless asked otherwise; a term not started goes last by validUntil; the id keeps pages stable. */
export function abonementOrderBy(
  filter: Pick<AbonementFilter, 'orderBy' | 'orderDirection'>,
): Prisma.LoyaltyAccountOrderByWithRelationInput[] {
  const direction = filter.orderDirection ?? OrderDirection.DESC;
  const order: Prisma.LoyaltyAccountOrderByWithRelationInput =
    filter.orderBy === AbonementOrderBy.VALID_UNTIL
      ? { validUntil: { sort: direction, nulls: 'last' } }
      : filter.orderBy === AbonementOrderBy.BALANCE
        ? { balance: direction }
        : { issuedAt: direction };
  return stableOrderBy<Prisma.LoyaltyAccountOrderByWithRelationInput>(
    order,
    direction,
  );
}
