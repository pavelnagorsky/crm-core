import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { CERTIFICATE_ENTRIES_DEFAULT_PAGE_SIZE } from '../constants/loyalty-certificates.constants.js';

/** A page of the journal of a certificate, newest line first. */
export class CertificateEntriesRequestDto {
  @ApiProperty({ type: Number, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiProperty({ type: Number, default: CERTIFICATE_ENTRIES_DEFAULT_PAGE_SIZE, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = CERTIFICATE_ENTRIES_DEFAULT_PAGE_SIZE;
}
