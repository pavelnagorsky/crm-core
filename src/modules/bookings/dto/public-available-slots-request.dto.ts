import { AvailableSlotsRequestDto } from '../../calendar/dto/available-slots-request.dto.js';
import { PromoCodeField } from '../decorators/promo-code-field.decorator.js';
import {
  PublicPageFrom,
  PublicPageTo,
} from '../decorators/public-page-dates.decorator.js';

/** Public slots of a selection on one page of dates; a promo code prices them with its promotion. */
export class PublicAvailableSlotsRequestDto extends AvailableSlotsRequestDto {
  @PromoCodeField()
  promoCode?: string;

  @PublicPageFrom()
  from?: string;

  @PublicPageTo()
  to?: string;
}
