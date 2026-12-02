import { ApiProperty } from '@nestjs/swagger';
import { EmailMessage, EmailStatus } from '@prisma/client';

/** The review request email of a visit. */
export class BookingReviewRequestEmailDto {
  @ApiProperty({ enum: EmailStatus, enumName: 'EmailStatus' })
  status: EmailStatus;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When it was sent; while not sent, when it was queued',
  })
  at: string;

  static fromEntity(
    this: void,
    email: EmailMessage,
  ): BookingReviewRequestEmailDto {
    return {
      status: email.status,
      at: (email.sentAt ?? email.queuedAt).toISOString(),
    };
  }
}
