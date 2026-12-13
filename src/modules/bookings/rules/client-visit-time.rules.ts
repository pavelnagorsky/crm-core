/** A service of a booking: its start and its own length, without the preparation after it. */
interface ClientVisitItem {
  startAt: Date;
  serviceDuration: number;
}

/** When the service ends for the client: the preparation after it is the salon's time. */
export function clientItemEnd(item: ClientVisitItem): Date {
  return new Date(item.startAt.getTime() + item.serviceDuration * 60_000);
}

/**
 * When the visit ends for the client: the end of the service that ends last. The preparation
 * between services of a bundle stays in, only the one after the last service is left out.
 */
export function clientVisitEnd(booking: {
  startAt: Date;
  items: readonly ClientVisitItem[];
}): Date {
  return new Date(
    Math.max(
      booking.startAt.getTime(),
      ...booking.items.map((item) => clientItemEnd(item).getTime()),
    ),
  );
}
