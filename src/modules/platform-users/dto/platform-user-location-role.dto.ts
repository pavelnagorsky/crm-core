import { ApiProperty } from '@nestjs/swagger';
import { BusinessRole } from '@prisma/client';

export class PlatformUserLocationRoleDto {
  @ApiProperty({ format: 'uuid' })
  locationId: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ enum: BusinessRole, enumName: 'BusinessRole' })
  role: BusinessRole;
}
