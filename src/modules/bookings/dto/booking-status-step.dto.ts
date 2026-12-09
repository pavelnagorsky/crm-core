import { ApiProperty } from '@nestjs/swagger';
import { BookingStatusStep } from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { BookingStatus } from '../enums/booking-status.enum.js';

/** One step of the status path of a visit: the status it got, when and by whom. */
export class BookingStatusStepDto {
  @ApiProperty({ enum: BookingStatus, enumName: 'BookingStatus' })
  status: BookingStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  at: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Who did it: a staff member, or the client for an online request or the client link. Null for automatic steps and old steps without a known author',
  })
  actorName: string | null;

  @ApiProperty({ enum: AuditActorRole, enumName: 'AuditActorRole' })
  actorRole: AuditActorRole;

  @ApiProperty({
    type: Boolean,
    description: 'Done by the system (completed after the visit, for example)',
  })
  automatic: boolean;

  static fromEntity(step: BookingStatusStep): BookingStatusStepDto {
    return Object.assign(new BookingStatusStepDto(), {
      status: step.status as BookingStatus,
      at: step.at.toISOString(),
      actorName: step.actorName,
      actorRole: step.actorRole as AuditActorRole,
      automatic: step.automatic,
    });
  }
}
