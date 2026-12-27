import { OmitType } from '@nestjs/swagger';
import { PlatformUsersRequestDto } from './platform-users-request.dto.js';

/** The filters of the list without paging and the tab. */
export class PlatformUsersSummaryRequestDto extends OmitType(
  PlatformUsersRequestDto,
  ['page', 'pageSize', 'orderBy', 'orderDirection', 'segment'] as const,
) {}
