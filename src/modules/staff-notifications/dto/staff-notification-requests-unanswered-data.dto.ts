import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** REQUESTS_UNANSWERED: requests of the day still pending when their time passed, those the reader follows. */
export class StaffNotificationRequestsUnansweredDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.REQUESTS_UNANSWERED] })
  kind: typeof StaffNotificationKind.REQUESTS_UNANSWERED;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-04',
    description: 'Location calendar day',
  })
  day: string;

  @ApiProperty({ type: Number, example: 3 })
  count: number;

  @ApiProperty({
    type: String,
    isArray: true,
    example: ['Анна К.', 'Олег П.'],
    description:
      'Clients of the first requests by time, up to 3; requests without a name are skipped',
  })
  clientNames: string[];
}
