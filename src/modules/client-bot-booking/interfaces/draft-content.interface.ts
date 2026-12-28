import { VisitRequest } from './visit-request.interface.js';

/** `ClientBotDraft.request`. */
export interface DraftContent {
  visit: VisitRequest;
  /** What the next text of the person answers. */
  asks: 'name' | 'forWhom' | null;
}
