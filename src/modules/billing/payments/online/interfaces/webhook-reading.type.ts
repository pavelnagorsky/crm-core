import { ProviderReply } from './provider-reply.interface.js';

/**
 * A notification never carries a result, only what to ask the provider about: a signed one may be old, repeated or
 * made by somebody who shares a test shop with us.
 */
export type WebhookReading =
  | { genuine: false; reply: ProviderReply }
  | {
      genuine: true;
      /** For providers with one address per shop; otherwise the address itself names the operation. */
      operationId: string | null;
      /** A dispute names only itself and its payment. */
      transactionUid: string | null;
      /** After we have handled it. */
      reply: ProviderReply;
    };
