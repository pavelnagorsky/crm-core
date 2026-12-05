/** A composition line as the cabinet sends it. */
export interface AbonementTemplateLineInput {
  /** An existing line: sold counters keep their link to it. */
  id?: string | null;
  /** SHARED: ignored, the line takes the template name. */
  title: string;
  /** PER_SERVICE: 1-200; SHARED: ignored. */
  visits?: number | null;
  serviceIds: string[];
}
