import { ApiProperty } from '@nestjs/swagger';
import { BusinessType } from '@prisma/client';
import { LaunchStepsDto } from '../../location-setup/dto/launch-steps.dto.js';

export class PlatformBusinessLocationDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({
    enum: BusinessType,
    enumName: 'BusinessType',
    nullable: true,
  })
  businessType: BusinessType | null;

  @ApiProperty({ type: String, nullable: true })
  city: string | null;

  @ApiProperty({ type: String, nullable: true })
  addressLine: string | null;

  @ApiProperty({ description: 'Clients can book by themselves' })
  isBookingOpen: boolean;

  @ApiProperty({
    type: () => LaunchStepsDto,
    nullable: true,
    description: 'How far the launch of the location got',
  })
  steps: LaunchStepsDto | null;
}
