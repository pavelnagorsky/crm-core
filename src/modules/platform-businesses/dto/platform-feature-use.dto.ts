import { ApiProperty } from '@nestjs/swagger';
import { PlatformFeature } from '@prisma/client';

export class PlatformFeatureUseDto {
  @ApiProperty({ enum: PlatformFeature, enumName: 'PlatformFeature' })
  feature: PlatformFeature;

  @ApiProperty()
  uses: number;
}
