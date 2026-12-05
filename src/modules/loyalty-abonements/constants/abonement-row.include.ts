import { Prisma } from '@prisma/client';

/** What the list, the client card and the operations need of an abonement. */
export const ABONEMENT_ROW_INCLUDE = {
  client: {
    select: { id: true, firstName: true, lastName: true, phone: true },
  },
  soldLocation: { select: { id: true, name: true } },
  abonement: { include: { template: { select: { id: true, name: true } } } },
  counters: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
  freezes: { orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }] },
} satisfies Prisma.LoyaltyAccountInclude;

/** The list row and what the card adds: the sale order and the seller. */
export const ABONEMENT_DETAIL_INCLUDE = {
  ...ABONEMENT_ROW_INCLUDE,
  order: { select: { id: true, locationId: true, occurredAt: true } },
  seller: { select: { id: true, name: true } },
} satisfies Prisma.LoyaltyAccountInclude;
