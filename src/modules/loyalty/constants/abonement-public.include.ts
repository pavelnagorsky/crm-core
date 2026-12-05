import { Prisma } from '@prisma/client';

/** What the public list of abonements of a client reads: counters with the services of their lines, freezes. */
export const ABONEMENT_PUBLIC_INCLUDE = {
  abonement: { select: { startDeadline: true } },
  freezes: { select: { startDate: true, endDate: true } },
  counters: {
    select: {
      id: true,
      initialVisits: true,
      balance: true,
      templateLine: {
        select: {
          removedAt: true,
          services: {
            select: {
              locationId: true,
              removedAt: true,
              service: { select: { title: true, status: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.LoyaltyAccountInclude;

export type AbonementPublicRow = Prisma.LoyaltyAccountGetPayload<{
  include: typeof ABONEMENT_PUBLIC_INCLUDE;
}>;

/** The same with the client, for the notice about the expiring term. */
export const ABONEMENT_NOTICE_INCLUDE = {
  ...ABONEMENT_PUBLIC_INCLUDE,
  client: {
    select: { firstName: true, lastName: true, phone: true, email: true },
  },
} satisfies Prisma.LoyaltyAccountInclude;

export type AbonementNoticeRow = Prisma.LoyaltyAccountGetPayload<{
  include: typeof ABONEMENT_NOTICE_INCLUDE;
}>;
