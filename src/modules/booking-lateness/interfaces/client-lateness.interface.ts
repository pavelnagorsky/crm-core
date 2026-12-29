/** What the client has said about being late to the visit as it stands now. */
export interface ClientLateness {
  minutes: number;
  /** Null: nobody of the salon has answered yet. */
  answer: { at: Date; name: string | null } | null;
}
