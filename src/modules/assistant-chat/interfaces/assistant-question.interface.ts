/** What the person asks: with words of their own or by a button. A button knows its business itself. */
export type AssistantAsk =
  | { kind: 'text'; brandId: string; text: string }
  /** A button under an answer. */
  | { kind: 'choice'; requestId: string; index: number }
  /** A failed request once more. */
  | { kind: 'retry'; requestId: string }
  /** «Кого позвать?» */
  | { kind: 'invite'; locationId: string; day: string }
  /** «Ответить с ИИ» under a review. */
  | { kind: 'reviewCard'; cardId: string };

export interface AssistantQuestion {
  /** Of the message in the channel: the same one of a person asks once. */
  externalId: string;
  ask: AssistantAsk;
}
