/** How a service takes several people of one visit (docs/resources-rental-tech.md, 6). */
export enum LinePartyMode {
  /** A line per person, the first one is the contact's, the others are guests (a company). */
  PERSON = 'PERSON',
  /** A line per place, each its own resource, all of them the contact's («Несколько столов»). */
  PLACES = 'PLACES',
  /** One resource line for everyone: people = partySize (a sauna for 6). */
  GUESTS = 'GUESTS',
}
