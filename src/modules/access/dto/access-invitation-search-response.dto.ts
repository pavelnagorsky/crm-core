import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { AccessInvitationResponseDto } from './access-invitation-response.dto.js';
export class AccessInvitationSearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: [AccessInvitationResponseDto] })
  items: AccessInvitationResponseDto[];
  constructor(
    items: AccessInvitationResponseDto[],
    page: number,
    pageSize: number,
    total: number,
  ) {
    super(page, pageSize, total);
    this.items = items;
  }
}
