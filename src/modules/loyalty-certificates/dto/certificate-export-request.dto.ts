import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { CertificateOrderBy } from '../enums/certificate-order-by.enum.js';
import { CertificateStatusFilter } from '../enums/certificate-status-filter.enum.js';
import { CertificateFilter } from '../interfaces/certificate-filter.interface.js';

/** The list filters of the export: the same search, without a page. */
export class CertificateExportRequestDto implements CertificateFilter {
  @ApiProperty({ type: String, required: false })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({
    enum: CertificateStatusFilter,
    enumName: 'CertificateStatusFilter',
    required: false,
  })
  @IsOptional()
  @IsEnum(CertificateStatusFilter)
  status?: CertificateStatusFilter;

  @ApiProperty({ type: String, format: 'uuid', required: false })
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
  })
  @IsOptional()
  @IsEnum(CertificateOrderBy)
  orderBy?: CertificateOrderBy;

  @ApiProperty({ enum: OrderDirection, enumName: 'OrderDirection', required: false })
  @IsOptional()
  @IsEnum(OrderDirection)
  orderDirection?: OrderDirection;
}
