import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';

/** A unique index of a channel and the error its violation means. */
export interface ChannelUniqueIndex {
  field: string;
  index: string;
  code: ErrorCodeEntry;
}
