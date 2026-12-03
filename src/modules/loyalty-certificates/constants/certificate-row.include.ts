import { Prisma } from '@prisma/client';

/** The client fields a certificate row shows. */
const CLIENT_SELECT = {
  select: { id: true, firstName: true, lastName: true, phone: true, email: true },
} as const;

/** What the list and the client card need of an account. */
export const CERTIFICATE_ROW_INCLUDE = {
  locations: { select: { locationId: true } },
  client: CLIENT_SELECT,
  soldLocation: { select: { id: true, name: true } },
} satisfies Prisma.LoyaltyAccountInclude;

/** The list row and what the card adds: the template, the sale order and the seller. */
export const CERTIFICATE_DETAIL_INCLUDE = {
  ...CERTIFICATE_ROW_INCLUDE,
  template: { select: { id: true, name: true } },
  order: { select: { id: true, locationId: true, occurredAt: true } },
  seller: { select: { id: true, name: true } },
} satisfies Prisma.LoyaltyAccountInclude;

/** Where a journal line happened and with whom. */
export const LOYALTY_ENTRY_INCLUDE = {
  location: { select: { id: true, name: true } },
  client: { select: { id: true, firstName: true, lastName: true } },
  booking: {
    select: {
      id: true,
      startAt: true,
      items: {
        select: { serviceTitle: true },
        orderBy: [{ sortOrder: 'asc' }, { startAt: 'asc' }],
      },
    },
  },
} satisfies Prisma.LoyaltyEntryInclude;
