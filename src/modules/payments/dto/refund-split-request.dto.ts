import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';

/** The amount to split: query of the refund split previews. */
export class RefundSplitRequestDto {
  @IsPositivePrice('The refund amount the split is asked for.')
  amount: string;
}
