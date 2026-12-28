import { ApiProperty } from '@nestjs/swagger';
import { PlatformUserSummary } from '../interfaces/platform-user-summary.interface.js';
import { PlatformUserTabsDto } from './platform-user-tabs.dto.js';

export class PlatformUsersSummaryDto {
  @ApiProperty({ description: 'Everyone, whatever the filters' })
  total: number;

  @ApiProperty({ description: 'Registered in the last 30 days' })
  new30Days: number;

  @ApiProperty({ description: 'Visited the cabinet in the last 7 days' })
  seen7Days: number;

  @ApiProperty()
  withoutBusiness: number;

  @ApiProperty({
    type: () => PlatformUserTabsDto,
    description: 'Numbers of the tabs under the same filters as the list',
  })
  tabs: PlatformUserTabsDto;

  static fromSummary(summary: PlatformUserSummary): PlatformUsersSummaryDto {
    const { all, owners, staff, none, ...tiles } = summary;
    return Object.assign(new PlatformUsersSummaryDto(), {
      ...tiles,
      tabs: { all, owners, staff, none },
    });
  }
}
