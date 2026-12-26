import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { AiPackChoiceDto } from './ai-pack-choice.dto.js';

export class CreateAiPaymentDto extends AiPackChoiceDto {
  @IsPositivePrice('The amount of the quote the owner has seen')
  expectedAmount: string;
}
