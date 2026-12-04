import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** REVIEW_CREATED; the visit fields are null for a review without a booking. */
export class StaffNotificationReviewDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.REVIEW_CREATED] })
  kind: typeof StaffNotificationKind.REVIEW_CREATED;

  @ApiProperty({ type: Number, minimum: 1, maximum: 5 })
  rating: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Анна К.',
    description: 'The author of the review',
  })
  clientName: string | null;

  @ApiProperty({ type: String, nullable: true })
  serviceTitle: string | null;

  @ApiProperty({ type: String, nullable: true })
  staffName: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  startAt: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endAt: string | null;
}
