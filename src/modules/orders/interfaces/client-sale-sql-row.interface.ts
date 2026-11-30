/** The id and amounts of a row of the sales page, as the database returns them. */
export interface ClientSaleSqlRow {
  id: string;
  amount: string;
  returned: string;
}
