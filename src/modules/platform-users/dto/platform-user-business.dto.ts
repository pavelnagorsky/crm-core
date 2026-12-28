import { ApiProperty } from '@nestjs/swagger';
import { BusinessRole } from '@prisma/client';

export class PlatformUserBusinessDto {
  @ApiProperty({ format: 'uuid' })
  brandId: string;

  @ApiProperty()
  name: string;

  @ApiProperty({
    enum: BusinessRole,
    enumName: 'BusinessRole',
    description: 'The highest role in the business',
  })
  role: BusinessRole;
}
