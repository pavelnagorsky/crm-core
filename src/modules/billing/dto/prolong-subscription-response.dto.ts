import { ApiProperty } from '@nestjs/swagger';
import { ProlongResult } from '../interfaces/prolong-result.interface.js';

export class ProlongSubscriptionResponseDto {
  @ApiProperty()
  dryRun: boolean;

  @ApiProperty({
    description:
      'true: the trial gets longer. false: free days after the paid period',
  })
  isTrial: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'New access end, exclusive',
  })
  accessEndsAt: Date;

  @ApiProperty({
    type: String,
    format: 'date',
    description: 'Last day with access in the timezone of the business',
  })
  lastAccessDate: string;

  static of(
    { isTrial, accessEndsAt, lastAccessDate }: ProlongResult,
    dryRun: boolean,
  ): ProlongSubscriptionResponseDto {
    return Object.assign(new ProlongSubscriptionResponseDto(), {
      dryRun,
      isTrial,
      accessEndsAt,
      lastAccessDate,
    });
  }
}
