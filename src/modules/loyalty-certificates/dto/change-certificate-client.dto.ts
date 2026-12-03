import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { CERTIFICATE_REASON_MAX_LENGTH } from '../constants/loyalty-certificates.constants.js';

export class ChangeCertificateClientDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'A client of the brand, or null to remove the link (a certificate given away).',
  })
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  clientId: string | null;

  @ApiProperty({
    type: String,
    maxLength: CERTIFICATE_REASON_MAX_LENGTH,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(CERTIFICATE_REASON_MAX_LENGTH)
  reason?: string | null;
}
