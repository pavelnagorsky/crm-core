import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { StaffServiceSetupItemDto } from './staff-service-setup-item.dto.js';

export class SetStaffServiceSetupDto {
  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description:
      'Price level of the staff member. Absent keeps it; null or the default level means base prices. Changing it needs pricing:write.',
  })
  @IsOptional()
  @IsUUID()
  priceLevelId?: string | null;

  @ApiProperty({
    type: () => StaffServiceSetupItemDto,
    isArray: true,
    description:
      'The full set of services the staff member performs. Services not listed are removed.',
  })
  @IsArray()
  @ArrayMaxSize(1000)
  @ArrayUnique((item: StaffServiceSetupItemDto) => item.serviceId)
  @ValidateNested({ each: true })
  @Type(() => StaffServiceSetupItemDto)
  services: StaffServiceSetupItemDto[];
}
