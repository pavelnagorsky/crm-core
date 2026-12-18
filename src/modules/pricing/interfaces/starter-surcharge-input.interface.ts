/** A surcharge a new location starts with (the «Вечер» rule of hourly services, docs/resources-rental-tech.md 5.5). */
export interface StarterSurchargeInput {
  name: string;
  /** Two-digit percent string, "30.00". */
  percent: string;
  /** ISO weekdays 1-7. */
  weekdays: number[];
  /** "HH:mm"; the end may be "24:00". */
  start: string;
  end: string;
  serviceIds: readonly string[];
  enabled: boolean;
}
