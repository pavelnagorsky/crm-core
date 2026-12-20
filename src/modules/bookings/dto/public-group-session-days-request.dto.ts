import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/** The days of the online schedule of group sessions, of one service when it is named. */
export class PublicGroupSessionDaysRequestDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'Only sessions of this service; all services without it',
  })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'Only sessions this staff member leads',
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}
