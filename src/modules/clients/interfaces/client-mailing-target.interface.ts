/** What decides whether a client gets a mailing message, and what it is written with. */
export interface ClientMailingTarget {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  optedOut: boolean;
  banned: boolean;
}
