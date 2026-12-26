import { SendStatuses } from './send-statuses.interface.js';

/** Answer of a bot process to a message; `S` is the enum of its statuses. */
export type SendAnswer<S extends SendStatuses> =
  | { status: S['SENT']; messageId: number }
  | { status: S['RETRY']; after: number }
  | { status: Exclude<S[keyof S], S['SENT'] | S['RETRY']> };
