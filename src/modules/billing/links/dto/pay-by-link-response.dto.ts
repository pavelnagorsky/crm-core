import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import { FormPostNextActionDto } from '../../dto/form-post-next-action.dto.js';
import { NoneNextActionDto } from '../../dto/none-next-action.dto.js';
import { RedirectNextActionDto } from '../../dto/redirect-next-action.dto.js';
import { PaymentNextActionType } from '../../enums/payment-next-action-type.enum.js';
import type { PaymentNextAction } from '../../interfaces/payment-next-action.type.js';

@ApiExtraModels(RedirectNextActionDto, FormPostNextActionDto, NoneNextActionDto)
export class PayByLinkResponseDto {
  @ApiProperty({
    oneOf: [
      { $ref: getSchemaPath(RedirectNextActionDto) },
      { $ref: getSchemaPath(FormPostNextActionDto) },
      { $ref: getSchemaPath(NoneNextActionDto) },
    ],
    discriminator: {
      propertyName: 'type',
      mapping: {
        [PaymentNextActionType.REDIRECT]: getSchemaPath(RedirectNextActionDto),
        [PaymentNextActionType.FORM_POST]: getSchemaPath(FormPostNextActionDto),
        [PaymentNextActionType.NONE]: getSchemaPath(NoneNextActionDto),
      },
    },
  })
  nextAction: PaymentNextAction;

  static of(nextAction: PaymentNextAction): PayByLinkResponseDto {
    return Object.assign(new PayByLinkResponseDto(), { nextAction });
  }
}
