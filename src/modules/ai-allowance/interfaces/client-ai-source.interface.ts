/** What the next dialogue is counted in. */
export interface ClientAiSource {
  isTrial: boolean;
  /** The key of AiAllowanceUse: «trial» or the id of the paid month. */
  period: string;
  limit: number;
  endsAt: Date;
}
