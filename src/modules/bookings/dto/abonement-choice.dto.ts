import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsUUID, ValidateIf } from 'class-validator';
import { AbonementChoiceMode } from '../../pricing/engine/enums/abonement-choice-mode.enum.js';

/**
 * Abonement of a booking line (docs/loyalty-stage3-api.md, section 5): AUTO - the one that ends
 * first, NONE - «Без абонемента», ACCOUNT - this abonement (409 ABONEMENT_NOT_APPLICABLE
 * { lineIndex, accountId, reason } when it does not fit).
 */
export class AbonementChoiceDto {
  @ApiProperty({ enum: AbonementChoiceMode, enumName: 'AbonementChoiceMode' })
  @IsEnum(AbonementChoiceMode)
  mode: AbonementChoiceMode;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description: 'The abonement for mode ACCOUNT',
  })
  @ValidateIf((dto: AbonementChoiceDto) => dto.mode === AbonementChoiceMode.ACCOUNT)
  @IsUUID()
  accountId?: string | null;
}
