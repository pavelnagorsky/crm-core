import { ApiProperty } from '@nestjs/swagger';
import { PlatformRequestStatus } from '@prisma/client';

export class PlatformRequestCountsDto {
  @ApiProperty()
  all: number;

  @ApiProperty()
  new: number;

  @ApiProperty()
  inProgress: number;

  @ApiProperty()
  waiting: number;

  @ApiProperty()
  resolved: number;

  @ApiProperty()
  spam: number;

  static fromCounts(
    counts: Map<PlatformRequestStatus, number>,
  ): PlatformRequestCountsDto {
    const of = (status: PlatformRequestStatus) => counts.get(status) ?? 0;
    return Object.assign(new PlatformRequestCountsDto(), {
      all: [...counts.values()].reduce((sum, count) => sum + count, 0),
      new: of(PlatformRequestStatus.NEW),
      inProgress: of(PlatformRequestStatus.IN_PROGRESS),
      waiting: of(PlatformRequestStatus.WAITING),
      resolved: of(PlatformRequestStatus.RESOLVED),
      spam: of(PlatformRequestStatus.SPAM),
    });
  }
}
