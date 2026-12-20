import { PromoCodeField } from '../decorators/promo-code-field.decorator.js';
import {
  PublicPageFrom,
  PublicPageTo,
} from '../decorators/public-page-dates.decorator.js';
import { PublicGroupSessionDaysRequestDto } from './public-group-session-days-request.dto.js';

/** One page of the online schedule of group sessions; a promo code prices it with its promotion. */
export class PublicGroupSessionsRequestDto extends PublicGroupSessionDaysRequestDto {
  @PromoCodeField()
  promoCode?: string;

  @PublicPageFrom()
  from?: string;

  @PublicPageTo()
  to?: string;
}
