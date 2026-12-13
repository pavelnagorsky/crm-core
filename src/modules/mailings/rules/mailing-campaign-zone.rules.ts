/**
 * The zone a one-off mailing is planned in: the first location of the brand (oldest first) the
 * mailing goes from, or the first location of the brand when it goes from all of them.
 */
export function campaignScheduleZone(
  locations: readonly { id: string; timezone: string }[],
  filterLocationIds: readonly string[],
  fallback: string,
): string {
  const wanted = new Set(filterLocationIds);
  const first = wanted.size ? locations.find((location) => wanted.has(location.id)) : locations[0];
  return first?.timezone ?? fallback;
}
