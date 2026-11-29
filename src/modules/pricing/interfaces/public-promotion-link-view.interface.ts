import { PublicPromotionView } from './public-promotion-view.interface.js';

/** A promotion opened by its shared link. */
export interface PublicPromotionLinkView extends PublicPromotionView {
  /** The sent code is the promotion's; null when the promotion has no code or none was sent. */
  codeMatches: boolean | null;
  /** The total limit is used up. */
  usedUp: boolean;
  /** Works for online booking. */
  online: boolean;
}
