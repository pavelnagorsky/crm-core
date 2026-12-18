import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { StaffSearchOrderBy } from '../enums/staff-search-order-by.enum.js';
import { StaffStatus } from '../enums/staff-status.enum.js';

export class StaffFilterDto extends PaginationRequestDto<StaffSearchOrderBy> {
  @ApiProperty({
    enum: StaffKind,
    enumName: 'StaffKind',
    description: 'People or resources: lists never mix them',
  })
  @IsEnum(StaffKind)
  kind: StaffKind;

  @ApiProperty({ type: String, required: false })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  search?: string;

  @ApiProperty({ enum: StaffStatus, enumName: 'StaffStatus', required: false })
  @IsOptional()
  @IsEnum(StaffStatus)
  status?: StaffStatus;
}
