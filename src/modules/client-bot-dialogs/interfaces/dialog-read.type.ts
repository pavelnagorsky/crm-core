import { ReplyFacts } from './reply-facts.interface.js';

/** What the model has read: its words are checked against it. */
export type DialogRead = Pick<ReplyFacts, 'data' | 'client' | 'fresh'>;
