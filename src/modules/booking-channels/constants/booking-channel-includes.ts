import { Prisma } from '@prisma/client';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';

/** What a channel shows of its locations: the composition of the channel, not location data. */
export const CHANNEL_LOCATION_LABEL_SELECT = {
  id: true,
  brandId: true,
  name: true,
  bookingSlug: true,
  city: true,
  addressLine: true,
} satisfies Prisma.LocationSelect;

/** Members of a channel: only active locations, in their order. */
const CHANNEL_MEMBERS = {
  where: { location: ACTIVE_LOCATION_WHERE },
  orderBy: { sortOrder: 'asc' },
  include: { location: { select: CHANNEL_LOCATION_LABEL_SELECT } },
} as const;

export const BOOKING_PAGE_INCLUDE = {
  coverFile: true,
  location: { select: CHANNEL_LOCATION_LABEL_SELECT },
  locations: CHANNEL_MEMBERS,
} satisfies Prisma.BookingPageInclude;

export const BOOKING_WIDGET_INCLUDE = {
  location: { select: CHANNEL_LOCATION_LABEL_SELECT },
  locations: CHANNEL_MEMBERS,
} satisfies Prisma.BookingWidgetInclude;

export const BOOKING_WIDGET_WITH_HISTORY_INCLUDE = {
  ...BOOKING_WIDGET_INCLUDE,
  initializationHistory: {
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  },
} satisfies Prisma.BookingWidgetInclude;
