import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { ParseBoolean } from '../../../shared/transforms/parse-boolean.transform.js';

export class CertificateTemplateListRequestDto {
  @ApiProperty({
    type: Boolean,
    required: false,
    default: true,
    description: 'false: only templates on sale.',
  })
  @IsOptional()
  @IsBoolean()
  @ParseBoolean()
  includeOffSale?: boolean;
}
