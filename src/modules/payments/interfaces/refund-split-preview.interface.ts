import { RefundSplit } from './refund-split.interface.js';

/** A refund split for the screen: the parts with the codes of their certificates. */
export interface RefundSplitPreview extends RefundSplit {
  certificateCodes: ReadonlyMap<string, string>;
}
