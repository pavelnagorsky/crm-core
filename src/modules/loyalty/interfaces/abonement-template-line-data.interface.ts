/** A checked composition line. */
export interface AbonementTemplateLineData {
  id: string | null;
  /** SHARED: the template name. */
  title: string;
  /** PER_SERVICE only; SHARED: null. */
  visits: number | null;
  /** Distinct, never empty. */
  serviceIds: string[];
}
