import { PreAuthorizeQuestion } from './pre-authorize-question.interface.js';
import { PreAuthorizeReading } from './pre-authorize-reading.type.js';
import { ProviderReply } from './provider-reply.interface.js';
import { ProviderRequest } from './provider-request.interface.js';

/** Of providers that ask before they take money. An extra guard: every rule must hold without it. */
export interface PreAuthorizeCheck {
  read(request: ProviderRequest): PreAuthorizeReading;
  reply(question: PreAuthorizeQuestion | null, allowed: boolean): ProviderReply;
}
