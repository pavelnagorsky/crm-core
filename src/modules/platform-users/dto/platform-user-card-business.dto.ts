import { ApiProperty } from '@nestjs/swagger';
import { BusinessRole } from '@prisma/client';
import { PlatformUserBusinessDto } from './platform-user-business.dto.js';
import { PlatformUserLocationRoleDto } from './platform-user-location-role.dto.js';

export class PlatformUserCardBusinessDto extends PlatformUserBusinessDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The business is deleted',
  })
  deletedAt: Date | null;

  @ApiProperty({
    enum: BusinessRole,
    enumName: 'BusinessRole',
    nullable: true,
    description: 'Role for the whole business',
  })
  brandRole: BusinessRole | null;

  @ApiProperty({ type: () => PlatformUserLocationRoleDto, isArray: true })
  locations: PlatformUserLocationRoleDto[];
}
