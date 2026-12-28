import { ApiProperty } from '@nestjs/swagger';
import { PlatformBusinessCounts } from '../interfaces/platform-business-counts.interface.js';

export class PlatformBusinessCountsDto {
  @ApiProperty()
  all: number;

  @ApiProperty()
  notLaunched: number;

  @ApiProperty()
  starting: number;

  @ApiProperty()
  working: number;

  @ApiProperty()
  quiet: number;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Cities to filter by, whatever the filters are',
  })
  cities: string[];

  static fromCounts(counts: PlatformBusinessCounts): PlatformBusinessCountsDto {
    return Object.assign(new PlatformBusinessCountsDto(), {
      all: counts.all,
      notLaunched: counts.byStage.NOT_LAUNCHED,
      starting: counts.byStage.STARTING,
      working: counts.byStage.WORKING,
      quiet: counts.byStage.QUIET,
      cities: counts.cities,
    });
  }
}
