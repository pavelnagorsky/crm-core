import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { CertificateOrderBy } from '../enums/certificate-order-by.enum.js';
import { CertificateStatusFilter } from '../enums/certificate-status-filter.enum.js';
import { CertificateFilter } from '../interfaces/certificate-filter.interface.js';

export class CertificateSearchDto
  extends PaginationRequestDto<CertificateOrderBy>
  implements CertificateFilter
{
  @ApiProperty({
    type: String,
    required: false,
    description:
      'The code (typed in any case, with or without a hyphen), the number, or the name or phone of the client of the certificate.',
  })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({
    enum: CertificateStatusFilter,
    enumName: 'CertificateStatusFilter',
    required: false,
    description: 'EXPIRING: ACTIVE with at most 14 days left.',
  })
  @IsOptional()
  @IsEnum(CertificateStatusFilter)
  status?: CertificateStatusFilter;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'The location the certificate was sold at.',
  })
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiProperty({
    enum: CertificateOrderBy,
    enumName: 'CertificateOrderBy',
    required: false,
    description: 'Default issuedAt, newest first.',
  })
  @IsOptional()
  @IsEnum(CertificateOrderBy)
  declare orderBy?: CertificateOrderBy;
}
