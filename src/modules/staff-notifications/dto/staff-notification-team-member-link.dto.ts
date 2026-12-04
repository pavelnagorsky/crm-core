import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** A person of the team. */
export class StaffNotificationTeamMemberLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.TEAM_MEMBER] })
  type: StaffNotificationLinkType.TEAM_MEMBER;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Null: access to the whole brand',
  })
  locationId: string | null;

  @ApiProperty({ type: String, format: 'uuid' })
  userId: string;
}
