import { Prisma } from '@prisma/client';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import {
  isPhoneTail,
  wholePhones,
} from '../../../shared/phone/phone-search-patterns.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingSearchFilterDto } from '../dto/booking-search-filter.dto.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { catalogItemMatch } from '../utils/catalog-item-filter.js';
import { parseSerialNumberQuery } from '../../../shared/utils/serial-number-query.js';

/** `narrowSearch`: the text finds no contacts and notes, a phone only by its last four digits or whole. */
export function bookingSearchWhere(
  locationId: string,
  dto: Partial<BookingSearchFilterDto>,
  participantStaffId?: string,
  timezone?: string,
  narrowSearch = false,
): Prisma.BookingWhereInput {
  const where: Prisma.BookingWhereInput = {
    location: ACTIVE_LOCATION_WHERE,
    locationId,
    deletedAt: null,
  };
  const and: Prisma.BookingWhereInput[] = [];

  if (dto.status) where.status = dto.status;
  if (dto.clientId) where.clientId = dto.clientId;
  if (dto.groupSessionId) where.groupSessionId = dto.groupSessionId;
  const catalogFilter = catalogStaffFilter(dto.staffIds, dto.catalogItemIds);
  if (catalogFilter) and.push(catalogFilter);
  if (participantStaffId)
    where.items = { some: { staffId: participantStaffId } };
  if (dto.startFrom || dto.startTo) {
    where.startAt = {};
    if (dto.startFrom)
      (where.startAt as Prisma.DateTimeFilter).gte = new Date(dto.startFrom);
    if (dto.startTo)
      (where.startAt as Prisma.DateTimeFilter).lte = new Date(dto.startTo);
  }
  if (dto.createdFrom || dto.createdTo) {
    where.createdAt = {};
    if (dto.createdFrom)
      (where.createdAt as Prisma.DateTimeFilter).gte = new Date(
        dto.createdFrom,
      );
    if (dto.createdTo)
      (where.createdAt as Prisma.DateTimeFilter).lte = new Date(dto.createdTo);
  }
  if (dto.startDateFrom || dto.startDateTo)
    and.push({
      startAt: TimeUtils.zonedDaysRange(
        dto.startDateFrom,
        dto.startDateTo,
        requireTimezone(timezone),
      ),
    });
  if (dto.createdDateFrom || dto.createdDateTo)
    and.push({
      createdAt: TimeUtils.zonedDaysRange(
        dto.createdDateFrom,
        dto.createdDateTo,
        requireTimezone(timezone),
      ),
    });
  and.push(...trafficFilters(dto));
  if (and.length) where.AND = and;

  const search = dto.search?.trim();
  if (search) {
    const serialNumber = parseSerialNumberQuery(search);
    const terms = search.split(regularExpressions.whitespace).filter(Boolean);
    where.OR = [
      { clientFirstName: { contains: search, mode: 'insensitive' } },
      { clientLastName: { contains: search, mode: 'insensitive' } },
      ...(narrowSearch
        ? hiddenPhone(search, !!participantStaffId)
        : contactsAndNotes(search)),
      {
        items: {
          some: { serviceTitle: { contains: search, mode: 'insensitive' } },
        },
      },
      {
        items: {
          some: { staffName: { contains: search, mode: 'insensitive' } },
        },
      },
      ...(serialNumber === null ? [] : [{ number: serialNumber }]),
    ];
    if (terms.length > 1)
      where.OR.push(
        {
          AND: terms.map((term) => ({
            OR: [
              { clientFirstName: { contains: term, mode: 'insensitive' } },
              { clientLastName: { contains: term, mode: 'insensitive' } },
            ],
          })),
        },
        {
          items: {
            some: {
              AND: terms.map((term) => ({
                staffName: { contains: term, mode: 'insensitive' as const },
              })),
            },
          },
        },
      );
  }

  return where;
}

function contactsAndNotes(search: string): Prisma.BookingWhereInput[] {
  return [
    { clientPhone: { contains: search } },
    { clientEmail: { contains: search, mode: 'insensitive' } },
    { notes: { contains: search, mode: 'insensitive' } },
    { internalNotes: { contains: search, mode: 'insensitive' } },
    { cancellationReason: { contains: search, mode: 'insensitive' } },
  ];
}

/** For a person who may not see the number: a part of it would let them guess it digit by digit. */
function hiddenPhone(
  search: string,
  ownBookings: boolean,
): Prisma.BookingWhereInput[] {
  if (!regularExpressions.phoneLike.test(search)) return [];
  const digits = search.replace(regularExpressions.nonDigit, '');
  if (!digits) return [];
  return [
    { clientPhone: { in: wholePhones(digits) } },
    ...(isPhoneTail(digits) ? [{ clientPhone: { endsWith: digits } }] : []),
    // A master sees the numbers of the people booked with them, except cancelled ones.
    ...(ownBookings
      ? [
          {
            clientPhone: { contains: digits },
            status: { not: BookingStatus.CANCELLED },
          },
        ]
      : []),
  ];
}

function catalogStaffFilter(
  staffIds: string[] | undefined,
  catalogItemIds: string[] | undefined,
): Prisma.BookingWhereInput | undefined {
  const staff = staffIds?.length ? staffIds : undefined;
  const catalogItems = catalogItemIds?.length ? catalogItemIds : undefined;
  if (staff && catalogItems) return catalogItemMatch(catalogItems, staff);
  if (staff) return { items: { some: { staffId: { in: staff } } } };
  if (catalogItems) return catalogItemMatch(catalogItems);
  return undefined;
}

function trafficFilters(
  dto: Partial<BookingSearchFilterDto>,
): Prisma.BookingWhereInput[] {
  const filters: Prisma.BookingWhereInput[] = [];
  if (dto.channels?.length) filters.push({ channel: { in: dto.channels } });
  const sources: Prisma.BookingWhereInput[] = [];
  if (dto.trafficSources?.length)
    sources.push({ trafficSource: { in: dto.trafficSources } });
  if (dto.trafficSourceNotSet) sources.push({ trafficSource: null });
  if (sources.length) filters.push({ OR: sources });
  const detail = dto.trafficSourceDetail?.trim();
  if (detail)
    filters.push({
      trafficSourceDetail: { equals: detail, mode: 'insensitive' },
    });
  const campaign = dto.utmCampaign?.trim();
  if (campaign)
    filters.push({
      trafficTouch: {
        is: { utmCampaign: { equals: campaign, mode: 'insensitive' } },
      },
    });
  if (dto.newClientsOnly) filters.push({ acquiredClient: { isNot: null } });
  return filters;
}

function requireTimezone(timezone: string | undefined): string {
  if (!timezone)
    throw new Error('Location timezone is required for calendar-day filters');
  return timezone;
}
