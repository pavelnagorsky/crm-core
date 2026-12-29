import { AssistantWaitingKind } from '../enums/assistant-waiting-kind.enum.js';

export interface AssistantWaiting {
  /** Null: nothing, but the answer is fresh, and «ещё» goes on with it. */
  kind: AssistantWaitingKind | null;
  /** The business the last answer is about: words said about another one are not for it. */
  brandId: string;
  /** Only for PRESS. */
  actionId: string | null;
  /** The person opened a screen of the bot after the answer: ordinary words are about that screen. */
  openedSince: boolean;
}
