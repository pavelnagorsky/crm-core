import { Prisma } from '@prisma/client';
import { AbonementTemplateLocationView } from './abonement-template-location-view.interface.js';
import { AbonementTemplateWithComposition } from './abonement-template-with-composition.interface.js';

/** A template with what its response shows besides its own rows. */
export interface AbonementTemplateView {
  template: AbonementTemplateWithComposition;
  currency: string;
  /** Without the ones voided with their sale. */
  soldCount: number;
  activeCount: number;
  /** Visit price per active line id, for the sale location (or the first services). */
  visitPrices: Map<string, Prisma.Decimal>;
  locations: AbonementTemplateLocationView[];
}
