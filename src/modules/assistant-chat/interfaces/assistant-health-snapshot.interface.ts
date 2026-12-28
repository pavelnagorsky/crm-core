export interface AssistantHealthSnapshot {
  answered: number;
  failed: number;
  /** Of any time. */
  lastAnswerAt: Date | null;
}
