import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** INVITATION_ACCEPTED: a person accepted an invitation to the team. */
export class StaffNotificationInvitationDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.INVITATION_ACCEPTED] })
  kind: typeof StaffNotificationKind.INVITATION_ACCEPTED;

  @ApiProperty({ type: String, example: 'Мария Иванова' })
  name: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Администратор',
    description: 'The role or access preset as people see it',
  })
  roleTitle: string | null;
}
