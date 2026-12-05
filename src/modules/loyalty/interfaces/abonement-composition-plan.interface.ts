/**
 * How a save changes the composition of a template (docs/loyalty-stage3-api.md, «Состав»):
 * what is kept or comes back (removedAt cleared), what is added, what is marked removedAt
 * because sales had it, and what is deleted because no sale had it.
 */
export interface AbonementCompositionPlan {
  /** Lines in the saved order; `id` null for a new one. Each one is saved active. */
  lines: {
    id: string | null;
    title: string;
    visits: number | null;
    sortOrder: number;
    /** Services of the line saved active: kept, restored or added. */
    serviceIds: string[];
  }[];
  /** Active service rows of saved lines the save takes out. */
  removedServices: { lineId: string; serviceId: string; mark: boolean }[];
  /** Active lines the save takes out. */
  removedLines: { id: string; mark: boolean }[];
  levelIds: string[];
  removedLevels: { priceLevelId: string; mark: boolean }[];
}
