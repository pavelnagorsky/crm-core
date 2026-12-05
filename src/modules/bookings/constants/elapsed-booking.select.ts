/** What the auto-completion cron needs of a due visit before it locks it. */
export const elapsedBookingSelect = {
  id: true,
  locationId: true,
  status: true,
  startAt: true,
  endAt: true,
  updatedAt: true,
} as const;
