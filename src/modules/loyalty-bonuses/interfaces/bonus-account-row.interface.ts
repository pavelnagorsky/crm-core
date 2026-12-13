/** A row of the bonus accounts list as the query reads it. Days are `YYYY-MM-DD`, money is a string. */
export interface BonusAccountRow {
  accountId: string;
  clientId: string;
  firstName: string;
  lastName: string;
  phone: string;
  balance: number;
  levelId: string | null;
  levelReviewOn: string | null;
  burnOn: string | null;
  spend12m: string;
  lastVisitDay: string | null;
  lastVisitLocationId: string | null;
  lastVisitLocationName: string | null;
}
