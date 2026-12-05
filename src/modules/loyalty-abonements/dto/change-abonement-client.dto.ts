import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { ABONEMENT_REASON_MAX_LENGTH } from '../constants/loyalty-abonements.constants.js';

export class ChangeAbonementClientDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'Another client of the brand.' })
  @IsUUID()
  clientId: string;

  @ApiProperty({
    type: String,
    maxLength: ABONEMENT_REASON_MAX_LENGTH,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(ABONEMENT_REASON_MAX_LENGTH)
  reason?: string | null;
}
