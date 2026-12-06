import { OrderWithItems } from './order-with-items.interface.js';
import { LineDiscountChoice } from '../../pricing/engine/interfaces/line-discount-choice.interface.js';
import { PricingMode } from '../../pricing/enums/pricing-mode.enum.js';

/** How the draft product lines of an order are priced again. */
export interface DraftRepricingOptions {
  /** PREVIEW (default) for a draft write, STORE for a confirmation. */
  mode?: PricingMode;
  /** Choices sent in this request, by product id (null = AUTO); checked strictly. */
  explicit?: ReadonlyMap<string, LineDiscountChoice | null>;
  /** Index of each product in the request, for PROMOTION_NOT_APPLICABLE. */
  lineIndexOf?: ReadonlyMap<string, number>;
  /** Sale moment of an immediate sale; drafts are sold now. */
  saleAt?: Date;
  /** The order as the caller has read it in this transaction; read again otherwise. */
  order?: OrderWithItems;
}
