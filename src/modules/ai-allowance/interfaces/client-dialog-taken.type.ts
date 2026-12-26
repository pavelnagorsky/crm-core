import { ClientAiRefusal } from '../enums/client-ai-refusal.enum.js';

/** A dialogue counted in a period, or why it was not: nothing is written then. */
export type ClientDialogTaken =
  | { period: string; refusal: null }
  | { period: null; refusal: ClientAiRefusal };
