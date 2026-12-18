import { DurationMode, Prisma } from '@prisma/client';

/**
 * What a reader of booking lines selects to know an hourly line (docs/resources-rental-tech.md): the duration mode
 * of the line's service. Spread into an item select or include.
 */
export const BOOKING_ITEM_HOURLY_SELECT = {
  service: { select: { durationMode: true } },
} satisfies Prisma.BookingItemSelect;

type HourlyRow = Prisma.BookingItemGetPayload<{
  select: typeof BOOKING_ITEM_HOURLY_SELECT;
}>;

/** The line's service is booked by the hour (RANGE). */
export function isHourlyItem(item: HourlyRow): boolean {
  return item.service.durationMode === DurationMode.RANGE;
}

/** The line with `hourly` in place of the selected service. */
export function withHourly<T extends HourlyRow>(
  item: T,
): Omit<T, 'service'> & { hourly: boolean } {
  const { service, ...rest } = item;
  return { ...rest, hourly: service.durationMode === DurationMode.RANGE };
}
