import { ApiProperty } from '@nestjs/swagger';
import { MailingScenarioType } from '@prisma/client';
import { IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { MailingSendStatusFilter } from '../enums/mailing-send-status-filter.enum.js';

/** The mailing log, newest first (docs/mailings-api.md, section 3.7). */
export class MailingSendSearchRequestDto extends PaginationRequestDto {
  @ApiProperty({ enum: MailingScenarioType, enumName: 'MailingScenarioType', required: false })
  @IsOptional()
  @IsEnum(MailingScenarioType)
  scenario?: MailingScenarioType;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  campaignId?: string;

  @ApiProperty({ enum: MailingSendStatusFilter, enumName: 'MailingSendStatusFilter', required: false })
  @IsOptional()
  @IsEnum(MailingSendStatusFilter)
  status?: MailingSendStatusFilter;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiProperty({ type: String, format: 'date-time', required: false, description: 'sendAt from, inclusive' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiProperty({ type: String, format: 'date-time', required: false, description: 'sendAt to, exclusive' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiProperty({ type: String, required: false, description: 'Client name or phone' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
