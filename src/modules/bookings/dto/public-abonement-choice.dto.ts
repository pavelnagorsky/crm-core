import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { AbonementChoiceMode } from '../../pricing/engine/enums/abonement-choice-mode.enum.js';

/** Online booking: NONE is the link «Оплатить отдельно», AUTO takes the abonement back. */
export class PublicAbonementChoiceDto {
  @ApiProperty({
    enum: [AbonementChoiceMode.AUTO, AbonementChoiceMode.NONE],
    enumName: 'PublicAbonementChoiceMode',
  })
  @IsIn([AbonementChoiceMode.AUTO, AbonementChoiceMode.NONE])
  mode: AbonementChoiceMode.AUTO | AbonementChoiceMode.NONE;
}
