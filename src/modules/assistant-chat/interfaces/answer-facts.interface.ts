export interface AnswerFacts {
  /** Everything the model has read besides the words of the person. */
  read: string;
  tools: readonly string[];
}
