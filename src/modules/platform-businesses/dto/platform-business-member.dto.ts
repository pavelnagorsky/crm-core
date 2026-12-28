import { ApiProperty } from '@nestjs/swagger';
import { PlatformBusinessMember } from '../interfaces/platform-business-member.interface.js';
import { PlatformBusinessMemberRoleDto } from './platform-business-member-role.dto.js';
import { PlatformBusinessOwnerDto } from './platform-business-owner.dto.js';

export class PlatformBusinessMemberDto extends PlatformBusinessOwnerDto {
  @ApiProperty({ type: () => PlatformBusinessMemberRoleDto, isArray: true })
  roles: PlatformBusinessMemberRoleDto[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When the first of the roles was given',
  })
  joinedAt: Date;

  static fromMember({
    user,
    roles,
  }: PlatformBusinessMember): PlatformBusinessMemberDto {
    return Object.assign(new PlatformBusinessMemberDto(), {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      lastSeenAt: user.lastSeenAt,
      roles: roles.map(({ role, locationName }) => ({ role, locationName })),
      joinedAt: new Date(
        Math.min(...roles.map(({ createdAt }) => createdAt.getTime())),
      ),
    });
  }
}
