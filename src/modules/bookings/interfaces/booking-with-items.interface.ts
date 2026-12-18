import { Prisma } from '@prisma/client';

export type BookingWithItems = Prisma.BookingGetPayload<{
  include: {
    acquiredClient: { select: { id: true } };
    items: {
      orderBy: { sortOrder: 'asc' };
      include: { service: { select: { durationMode: true } } };
    };
  };
}>;
