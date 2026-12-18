/** Which staff a mixed read takes (docs/resources-rental-tech.md, 3.2). */
export enum StaffScope {
  PEOPLE = 'PEOPLE',
  RESOURCES = 'RESOURCES',
  /** People and resources: booking, slots, calendar, pricing. */
  PERFORMERS = 'PERFORMERS',
}
