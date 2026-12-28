import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { PlatformNoteDto } from './platform-note.dto.js';

export class PlatformNotesResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => PlatformNoteDto, isArray: true })
  items: PlatformNoteDto[];

  constructor(
    items: PlatformNoteDto[],
    page: number,
    pageSize: number,
    totalItems: number,
  ) {
    super(page, pageSize, totalItems);
    this.items = items;
  }
}
