import { IsPositivePrice } from '../../../../shared/decorators/is-price.decorator.js';
import { PreviewPaymentLinkDto } from './preview-payment-link.dto.js';

export class CreatePaymentLinkDto extends PreviewPaymentLinkDto {
  @IsPositivePrice('`amount` of the preview the administrator has seen')
  expectedAmount: string;
}
