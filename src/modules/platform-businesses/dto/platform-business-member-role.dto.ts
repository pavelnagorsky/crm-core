import { ApiProperty } from '@nestjs/swagger';
import { BusinessRole } from '@prisma/client';

export class PlatformBusinessMemberRoleDto {
  @ApiProperty({ enum: BusinessRole, enumName: 'BusinessRole' })
  role: BusinessRole;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null: the role holds for the whole business',
  })
  locationName: string | null;
}
