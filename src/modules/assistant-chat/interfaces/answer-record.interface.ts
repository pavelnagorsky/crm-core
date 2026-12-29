/** A booking or a client the answer names: a button that opens the card. Stored in `AssistantRequest.records`. */
export interface AnswerRecord {
  kind: 'booking' | 'client';
  id: string;
  /** «14:00 Анна Ковалёва» */
  label: string;
}
