import { PriceRuleStatus } from '../enums/price-rule-status.enum.js';

/** A live public promotion a mailing link can carry (docs/mailings-api.md, section 3.4). */
export interface MailingPromotionOption {
  id: string;
  locationId: string;
  name: string;
  publicName: string | null;
  promoCode: string | null;
  /** For birthday clients (`clientFilter = BIRTHDAY`). */
  birthday: boolean;
  status: PriceRuleStatus.ACTIVE | PriceRuleStatus.SCHEDULED;
}
