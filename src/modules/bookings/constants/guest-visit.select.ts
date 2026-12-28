import { Prisma } from '@prisma/client';

/** What «Мои записи» reads of a visit (docs/guest-page-api.md): no name, contacts or notes of the client. */
export const guestVisitSelect = {
  id: true,
  locationId: true,
  status: true,
  startAt: true,
  endAt: true,
  deletedAt: true,
  partySize: true,
  items: {
    orderBy: { sortOrder: 'asc' as const },
    select: {
      serviceId: true,
      staffId: true,
      serviceTitle: true,
      staffName: true,
      staffKind: true,
      serviceDuration: true,
      clientShare: true,
      people: true,
      startAt: true,
      customPrice: true,
      chargedPrice: true,
      abonementCounterId: true,
      service: { select: { imageFile: { select: { url: true } } } },
    },
  },
} satisfies Prisma.BookingSelect;
