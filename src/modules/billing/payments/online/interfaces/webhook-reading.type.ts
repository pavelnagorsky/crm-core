import { ProviderReply } from './provider-reply.interface.js';

/**
 * A notification never carries a result, only what to ask the provider about: a signed one may be old, repeated or
 * made by somebody who shares a test shop with us.
 */
export type WebhookReading =
  | { genuine: false; reply: ProviderReply }
  | {
      genuine: true;
      /** Ours. Null when the notification names only a transaction. */
      operationId: string | null;
      /** A dispute names only itself and its payment. */
      transactionUid: string | null;
      /** After we have handled it. */
      reply: ProviderReply;
    };
