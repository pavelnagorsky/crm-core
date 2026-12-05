/** The counter of a booking item paid by an abonement, as responses show it. */
export const bookingItemAbonementSelect = {
  select: {
    title: true,
    initialVisits: true,
    balance: true,
    account: { select: { name: true, validUntil: true } },
  },
} as const;
