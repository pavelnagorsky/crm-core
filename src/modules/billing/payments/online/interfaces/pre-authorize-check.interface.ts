import { PreAuthorizeQuestion } from './pre-authorize-question.interface.js';
import { ProviderReply } from './provider-reply.interface.js';
import { ProviderRequest } from './provider-request.interface.js';

/** Of providers that ask before they take money. An extra guard: every rule must hold without it. */
export interface PreAuthorizeCheck {
  /** Null: not from the provider. */
  read(request: ProviderRequest): PreAuthorizeQuestion | null;
  reply(question: PreAuthorizeQuestion, allowed: boolean): ProviderReply;
  /** To a request that is not from the provider. */
  readonly refusal: ProviderReply;
}
