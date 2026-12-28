import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { PlatformSmsOutcome } from '../enums/platform-sms-outcome.enum.js';
import { PlatformSmsPage } from '../interfaces/platform-sms-page.interface.js';
import { PlatformSmsCountsDto } from './platform-sms-counts.dto.js';
import { PlatformSmsRequestDto } from './platform-sms-request.dto.js';
import { PlatformSmsDto } from './platform-sms.dto.js';

export class PlatformSmsResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => PlatformSmsDto, isArray: true })
  items: PlatformSmsDto[];

  @ApiProperty({
    type: () => PlatformSmsCountsDto,
    description: 'Numbers of the tabs under the same search and period',
  })
  counts: PlatformSmsCountsDto;

  constructor(page: number, pageSize: number, totalItems: number) {
    super(page, pageSize, totalItems);
  }

  static fromPage(
    { rows, brandNames, counts }: PlatformSmsPage,
    { page, pageSize, outcome }: PlatformSmsRequestDto,
  ): PlatformSmsResponseDto {
    const totals = {
      [PlatformSmsOutcome.SENT]: counts.sent,
      [PlatformSmsOutcome.FAILED]: counts.failed,
    };
    const response = new PlatformSmsResponseDto(
      page,
      pageSize,
      outcome ? totals[outcome] : counts.all,
    );
    response.items = rows.map((row) => PlatformSmsDto.fromRow(row, brandNames));
    response.counts = counts;
    return response;
  }
}
