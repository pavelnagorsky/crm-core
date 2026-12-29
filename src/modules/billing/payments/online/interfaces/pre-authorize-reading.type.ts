import { PreAuthorizeQuestion } from './pre-authorize-question.interface.js';
import { ProviderReply } from './provider-reply.interface.js';

export type PreAuthorizeReading =
  | { genuine: false; reply: ProviderReply }
  /** Null: from the provider, but we do not understand it. Refuse and raise an alarm: sales have stopped. */
  | { genuine: true; question: PreAuthorizeQuestion | null };
