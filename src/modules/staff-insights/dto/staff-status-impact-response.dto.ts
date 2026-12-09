import { ApiProperty } from '@nestjs/swagger';
import { StaffStatusImpact } from '../interfaces/staff-status-impact.interface.js';
import { StaffSeatsDto } from './staff-seats.dto.js';

export class StaffStatusImpactResponseDto {
  @ApiProperty({
    type: Number,
    description:
      'Visits from now on, waiting or confirmed, with a service of the member. They stay in the journal.',
  })
  futureBookings: number;

  @ApiProperty({
    type: String,
    description:
      'First day whose shifts a deactivation removes (tomorrow in the location, today stays), YYYY-MM-DD.',
  })
  shiftsRemovedFrom: string;

  @ApiProperty({
    type: Boolean,
    description: 'The member has a cabinet login.',
  })
  hasLogin: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'The login is an owner or manager one, so a deactivation leaves that access.',
  })
  keepsOwnerOrAdminRole: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'The card can be deleted: no visits, earnings, sales, sold certificates or abonements, reviews.',
  })
  deletable: boolean;

  @ApiProperty({
    type: () => StaffSeatsDto,
    nullable: true,
    description: 'Seats of the plan; null when it has no limit.',
  })
  seats: StaffSeatsDto | null;

  static fromImpact(impact: StaffStatusImpact): StaffStatusImpactResponseDto {
    const dto = new StaffStatusImpactResponseDto();
    dto.futureBookings = impact.futureBookings;
    dto.shiftsRemovedFrom = impact.shiftsRemovedFrom;
    dto.hasLogin = impact.hasLogin;
    dto.keepsOwnerOrAdminRole = impact.keepsOwnerOrAdminRole;
    dto.deletable = impact.deletable;
    dto.seats = impact.seats;
    return dto;
  }
}
