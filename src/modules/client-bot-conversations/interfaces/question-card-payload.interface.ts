/** Kept with a card of a question. */
export interface QuestionCardPayload {
  /** The state of the question below the answer the person has just written: it comes whatever the question is by now. */
  afterReply?: boolean;
  /** Only for the first showing: what became of that answer. */
  note?: string | null;
}
