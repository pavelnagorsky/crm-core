import { Prisma } from '@prisma/client';
import { ABONEMENT_TEMPLATE_INCLUDE } from '../constants/abonement-template.include.js';

export type AbonementTemplateWithComposition =
  Prisma.AbonementTemplateGetPayload<{
    include: typeof ABONEMENT_TEMPLATE_INCLUDE;
  }>;
