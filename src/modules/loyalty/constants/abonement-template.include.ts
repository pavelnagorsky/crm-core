import { Prisma } from '@prisma/client';

/** A template with its whole composition, removed rows included (AbonementTemplateWithComposition). */
export const ABONEMENT_TEMPLATE_INCLUDE = {
  lines: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    include: {
      services: {
        include: {
          service: {
            select: {
              id: true,
              title: true,
              locationId: true,
              status: true,
              price: true,
              sortOrder: true,
            },
          },
        },
      },
    },
  },
  levels: {
    include: {
      priceLevel: {
        select: {
          id: true,
          name: true,
          locationId: true,
          isDefault: true,
          sortOrder: true,
        },
      },
    },
  },
} satisfies Prisma.AbonementTemplateInclude;
